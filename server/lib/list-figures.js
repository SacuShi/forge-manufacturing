'use strict';
// "Your BP" figures on the profit lists: how much your blueprint, skills, structure and BUILD TICKS change a row's material
// cost and build time. The list's baseline buys every component at the list's own prices (as the pre-compute does); your
// figures differ only where you own a blueprint, or you ticked "I build this" on a component, so rows stay comparable.

const IM = require('./industry-math');
const { dbAll } = require('./db');
const { chainCost, recipeChain } = require('./build-chain');
const { getHubPrices, blueprintMaterialsCache } = require('./market-cache');

/** A function giving the list's cost of one unit of a material at a hub, every component bought (null = no price), or null while prices load. */
async function listUnitCost(regionId) {
  const prices = getHubPrices(regionId);
  if (!prices) return null;
  const bpByProduct = {};
  const qtyByBp = {};
  for (const b of await dbAll('SELECT blueprint_id, product_id, product_quantity FROM blueprints')) {
    bpByProduct[b.product_id] = b.blueprint_id;
    qtyByBp[b.blueprint_id] = b.product_quantity || 1;
  }
  const materialsByBp = Object.fromEntries(blueprintMaterialsCache);
  return (materialId) => chainCost(materialId, 1, { prices, materialsByBp, bpByProduct, qtyByBp }).cost;   // bought, as the list estimate
}

/** Cost of one run's materials with `materialMult` applied, as a share of the unresearched cost. Null if unknown. */
function materialFactor(materials, materialMult, unitCost) {
  let base = 0;
  let yours = 0;
  for (const m of IM.jobMaterials(materials, 1, materialMult)) {
    const unit = unitCost(m.material_id);
    if (unit === null) return null;
    base  += unit * m.base;
    yours += unit * m.qty;
  }
  return base > 0 ? yours / base : null;
}


// ── Whole-chain factors: component blueprints you own, and the time spent building components ────────────────────────

// Recipe data (static SDE): product → blueprint, units per run, base seconds per run. Read once per process.
let recipeRows = null;
let materialsObj = { size: -1, obj: {} };
async function recipeBook() {
  if (!recipeRows) {
    const bpByProduct = {}, qtyByBp = {}, secondsByBp = {};
    for (const b of await dbAll('SELECT blueprint_id, product_id, product_quantity, build_time FROM blueprints')) {
      bpByProduct[b.product_id] = b.blueprint_id;
      qtyByBp[b.blueprint_id] = b.product_quantity || 1;
      secondsByBp[b.blueprint_id] = b.build_time || 0;
    }
    recipeRows = { bpByProduct, qtyByBp, secondsByBp };
  }
  if (materialsObj.size !== blueprintMaterialsCache.size) materialsObj = { size: blueprintMaterialsCache.size, obj: Object.fromEntries(blueprintMaterialsCache) };
  return { ...recipeRows, materialsByBp: materialsObj.obj };
}

/** The list's baseline recipe data + prices for a hub, or null while its prices load. */
async function listChainContext(regionId) {
  const prices = getHubPrices(regionId);
  if (!prices) return null;
  return { prices, ...(await recipeBook()) };
}

// Static game data, read once: each blueprint's activity and product group, and the skills its manufacturing needs.
let blueprintFacts = null;
async function loadBlueprintFacts() {
  if (blueprintFacts) return blueprintFacts;
  const info = new Map();
  for (const r of await dbAll(`SELECT b.blueprint_id, COALESCE(b.activity_id, 1) AS activity_id, i.group_id
                               FROM blueprints b LEFT JOIN items i ON i.type_id = b.product_id`)) info.set(r.blueprint_id, r);
  const skills = new Map();
  for (const r of await dbAll('SELECT blueprint_id, skill_id FROM blueprint_skills WHERE activity_id = 1')) {
    if (!skills.has(r.blueprint_id)) skills.set(r.blueprint_id, []);
    skills.get(r.blueprint_id).push({ skill_id: r.skill_id });
  }
  blueprintFacts = { info, skills };
  return blueprintFacts;
}

/**
 * Time multiplier for building a COMPONENT from blueprint `bpId` with its TE: your skills, the structure's and rigs'
 * time bonus for that product, and reactions' own rule. Same maths as the product's own time (industry-math).
 */
async function componentTimeFor({ skillMap, setup, reactionSetup }) {
  const { info, skills } = await loadBlueprintFacts();
  return (bpId, te) => {
    const f = info.get(bpId);
    if (f && f.activity_id === 9) return reactionSetup ? IM.reactionModifiers(reactionSetup, f.group_id, skillMap).timeMult : IM.reactionTimeMultiplier({ skillMap });
    const mods = setup ? IM.modifiersForProduct(setup, f?.group_id) : { timeMult: 1 };
    return IM.timeMultiplier({ skillMap, requiredSkills: skills.get(bpId) || [], blueprintTe: te, modsTimeMult: mods.timeMult });
  };
}

/** Structure/rig material multiplier for building a COMPONENT from blueprint `bpId` (1 = none), by the product's family. */
async function componentMatMultFor({ skillMap, setup, reactionSetup }) {
  const { info } = await loadBlueprintFacts();
  return (bpId) => {
    const f = info.get(bpId);
    const react = f && f.activity_id === 9;
    const s = react ? reactionSetup : setup;
    if (!s) return 1;
    return (react ? IM.reactionModifiers(s, f.group_id, skillMap) : IM.modifiersForProduct(s, f?.group_id)).matMult;
  };
}

/**
 * How your blueprints, skills, structure and build ticks change a recipe's material cost and total time, as ratios of
 * the list's baseline (the same prices, every component bought):
 *   material_factor   — your cost of the whole chain ÷ the baseline's
 *   time_factor       — your hours (product run + components you build) ÷ the baseline's
 *   build_time_factor — the product's own run alone (for the "build time" column)
 *   built             — [{ typeId, units }] components your ticks build (empty = the row used no build choices)
 * `ownedByBp` is your best ME/TE per blueprint, so a component blueprint you own counts at ITS ME/TE too.
 * `buildSet` = Set of component type ids you build. Null when a price is missing.
 */
function chainFactors({ base, materials, materialMult, ownSeconds, ownTimeMult, ownedByBp, timeFor, matMultFor, buildSet }) {
  const estimate = recipeChain(materials.map(m => ({ material_id: m.material_id, quantity: m.quantity })), base);
  const yours = recipeChain(
    IM.jobMaterials(materials, 1, materialMult).map(m => ({ material_id: m.material_id, quantity: m.qty })),
    { ...base, ownedByBp, timeFor, matMultFor, buildSet },
  );
  if (estimate.cost === null || yours.cost === null || !(estimate.cost > 0)) return null;
  const estimateSeconds = (ownSeconds || 0) + estimate.seconds;
  const yourSeconds     = (ownSeconds || 0) * ownTimeMult + yours.seconds;
  return {
    material_factor:   yours.cost / estimate.cost,
    time_factor:       estimateSeconds > 0 ? yourSeconds / estimateSeconds : ownTimeMult,
    build_time_factor: ownTimeMult,
    built:             yours.built,
  };
}

module.exports = { recipeBook, blueprintFacts: loadBlueprintFacts, listUnitCost, materialFactor, listChainContext, componentTimeFor, componentMatMultFor, chainFactors };
