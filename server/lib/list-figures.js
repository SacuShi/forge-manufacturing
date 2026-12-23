'use strict';
// "Your BP" figures on the profit lists: how much your blueprint, skills and structure change a row's material cost and
// build time. The row keeps the list's own prices (a component counts at the cheaper of building or buying it, exactly
// as the pre-compute does), so an owned row and an unowned one are compared like for like.

const IM = require('./industry-math');
const { dbAll } = require('./db');
const { calculateMaterialCostSync, recipeChain } = require('./build-chain');
const { getHubPrices, blueprintMaterialsCache } = require('./market-cache');

/** A function giving the list's cost of one unit of a material at a hub (null = no price), or null while prices load. */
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
  return (materialId) => calculateMaterialCostSync(materialId, 1, prices, materialsByBp, bpByProduct, qtyByBp);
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

/** The unresearched recipe data for a hub's list, or null while its prices load. */
async function listChainContext(regionId) {
  const prices = getHubPrices(regionId);
  if (!prices) return null;
  const bpByProduct = {};
  const qtyByBp = {};
  const secondsByBp = {};
  for (const b of await dbAll('SELECT blueprint_id, product_id, product_quantity, build_time FROM blueprints')) {
    bpByProduct[b.product_id] = b.blueprint_id;
    qtyByBp[b.blueprint_id] = b.product_quantity || 1;
    secondsByBp[b.blueprint_id] = b.build_time || 0;
  }
  return { prices, materialsByBp: Object.fromEntries(blueprintMaterialsCache), bpByProduct, qtyByBp, secondsByBp };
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
async function componentTimeFor({ skillMap, setup }) {
  const { info, skills } = await loadBlueprintFacts();
  return (bpId, te) => {
    const f = info.get(bpId);
    if (f && f.activity_id === 9) return IM.reactionTimeMultiplier({ skillMap });
    const mods = setup ? IM.modifiersForProduct(setup, f?.group_id) : { timeMult: 1 };
    return IM.timeMultiplier({ skillMap, requiredSkills: skills.get(bpId) || [], blueprintTe: te, modsTimeMult: mods.timeMult });
  };
}

/**
 * How your blueprints, skills and structure change a recipe's material cost and total time, as ratios of the
 * unresearched estimate (same prices, same buy-or-build choices rule):
 *   material_factor — your cost of the whole chain ÷ the estimate's
 *   time_factor     — your hours (product run + components you'd build) ÷ the estimate's
 *   build_time_factor — the product's own run alone (for the "build time" column)
 * `ownedByBp` is your best ME/TE per blueprint, so a component blueprint you own counts at ITS ME/TE too.
 * Null when a price is missing.
 */
function chainFactors({ base, materials, materialMult, ownSeconds, ownTimeMult, ownedByBp, timeFor }) {
  const estimate = recipeChain(materials.map(m => ({ material_id: m.material_id, quantity: m.quantity })), base);
  const yours = recipeChain(
    IM.jobMaterials(materials, 1, materialMult).map(m => ({ material_id: m.material_id, quantity: m.qty })),
    { ...base, ownedByBp, timeFor },
  );
  if (estimate.cost === null || yours.cost === null || !(estimate.cost > 0)) return null;
  const estimateSeconds = (ownSeconds || 0) + estimate.seconds;
  const yourSeconds     = (ownSeconds || 0) * ownTimeMult + yours.seconds;
  return {
    material_factor:   yours.cost / estimate.cost,
    time_factor:       estimateSeconds > 0 ? yourSeconds / estimateSeconds : ownTimeMult,
    build_time_factor: ownTimeMult,
  };
}

module.exports = { listUnitCost, materialFactor, listChainContext, componentTimeFor, chainFactors };
