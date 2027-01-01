'use strict';
// What a material costs, and how long it takes, when it can either be bought or built from its own blueprint.
// ONE implementation for the pre-compute (the lists' baseline estimate) and for "your figures" (your build ticks,
// your blueprints' ME/TE and your skills), so the two are compared like for like.
//
//   • DEFAULT = BUY every component at its market price. A component is built only when its type id is in
//     `ctx.buildSet` (the user's "I build this" ticks, remembered per component) and it has a recipe. A built
//     component's own materials follow the same rule in turn, to any depth.
//   • Building N units costs N / (units one run makes) runs' worth of materials, and that share of the run's time.
//   • Time: the component blueprint's own build time × that share, × your TE and skills when `timeFor` is given.
//   • ME: the blueprint's own ME (yours when you own it, else 0) scales its materials, × the structure's/rigs' material
//     bonus for that product when `matMultFor` is given.
//
// A material with no price anywhere and no recipe has an UNKNOWN cost (null), never 0.

const IM = require('./industry-math');

const MAX_DEPTH = 10; // circular blueprint references stop here

/** Price fallback chain: sell → buy → 30-day average. Never read prices[id].buy directly. */
function resolvePrice(prices, typeId) {
  return prices[typeId]?.sell || prices[typeId]?.buy || prices[typeId]?.avg30d || 0;
}

/** Does this type id have a recipe (blueprint with materials) in the context's data? */
function recipeFor(ctx, typeId) {
  const bpId = ctx.bpByProduct[typeId];
  if (!bpId) return null;
  const mats = ctx.materialsByBp[bpId] || [];
  return mats.length > 0 ? { bpId, mats } : null;
}

function inBuildSet(ctx, typeId) {
  const s = ctx.buildSet;
  return !!s && (s instanceof Set ? s.has(typeId) : !!s[typeId]);
}

/**
 * ctx: {
 *   prices, materialsByBp, bpByProduct,
 *   buildSet  Set|object of component type ids the user builds   (default: none — everything is bought)
 *   qtyByBp   {bpId: units one run makes}   (default 1)
 *   secondsByBp {bpId: base build seconds of one run}   (default: time is not counted)
 *   ownedByBp Map|object bpId → {me, te} of the best blueprint you hold   (default: none, ME 0 / TE 0)
 *   timeFor(bpId, te) → time multiplier for that blueprint (skills, TE, structure). Default: TE only.
 *   matMultFor(bpId) → structure/rig material multiplier for that blueprint. Default 1.
 * }
 * Returns { cost: number|null, seconds: number, built: [{ typeId, units }] } for `quantity` units of the material.
 * `built` lists every component built (this one and the ones inside it).
 */
function chainCost(materialId, quantity, ctx, depth = 0) {
  const unit = resolvePrice(ctx.prices, materialId);
  const buyCost = unit > 0 ? unit * quantity : null;
  const bought = { cost: buyCost, seconds: 0, built: [] };
  if (depth > MAX_DEPTH) return bought;

  const recipe = recipeFor(ctx, materialId);
  if (!recipe) return bought;
  const forced = inBuildSet(ctx, materialId);
  // Bought by default. A component with no price anywhere can't be bought, so its recipe is the only way to cost it.
  if (!forced && buyCost !== null) return bought;

  const { bpId, mats } = recipe;
  const share = quantity / ((ctx.qtyByBp && ctx.qtyByBp[bpId]) || 1);   // runs' worth needed
  const owned = ctx.ownedByBp instanceof Map ? ctx.ownedByBp.get(bpId) : ctx.ownedByBp?.[bpId];
  const meMult = IM.blueprintMeMult(owned?.me ?? 0) * (ctx.matMultFor ? ctx.matMultFor(bpId) : 1);
  const baseSeconds = ctx.secondsByBp?.[bpId] || 0;
  const timeMult = ctx.timeFor ? ctx.timeFor(bpId, owned?.te ?? 0) : 1 - (owned?.te ?? 0) / 100;

  let cost = 0;
  let seconds = baseSeconds * timeMult * share;
  const built = [{ typeId: materialId, units: quantity }];
  for (const sub of mats) {
    const c = chainCost(sub.material_id, sub.quantity * meMult * share, ctx, depth + 1);
    if (c.cost === null) { cost = null; break; }
    cost += c.cost;
    seconds += c.seconds;
    built.push(...c.built);
  }
  return cost === null ? bought : { cost, seconds, built };   // inputs unpriced: building can't be costed, so it is bought
}

/**
 * A product's whole recipe for one run: material cost (null if any material is unpriced), the seconds spent building
 * the components that are ticked (NOT the product's own time), and which components those are.
 * `materials` = [{ material_id, quantity }] already at the product blueprint's own ME (job-rounded by the caller).
 */
function recipeChain(materials, ctx) {
  let cost = 0;
  let seconds = 0;
  const built = [];
  for (const m of materials) {
    const c = chainCost(m.material_id, m.quantity, ctx);
    if (c.cost === null) return { cost: null, seconds: 0, built: [] };
    cost += c.cost;
    seconds += c.seconds;
    built.push(...c.built);
  }
  return { cost, seconds, built };
}

// ── True Profit's side of "I build this" ──────────────────────────────────────────────────────────────────────────────
// Turns the product's job materials into the RAW materials to buy plus the component jobs to run, for the components the
// pilot ticked (and owns a blueprint for), to any depth. Unlike the lists' per-unit estimate above, a real job is whole
// runs: 2,911 units of a component one run makes 1 of is 2,911 runs; one that makes 100 per run, 30 runs (rounded up). The
// same component needed by two parents is ONE job for the combined units, so the demand is worked out until it settles.

const MAX_PASSES = 14;   // ≥ the deepest chain; stops circular blueprint references

/** The "I build this" type ids a request carries: whole numbers only, at most 500; anything else means no ticks. */
function parseBuildIds(raw) {
  return (Array.isArray(raw) ? raw : []).map(Number).filter(Number.isInteger).slice(0, 500);
}

/** The asset stacks that may be taken off what is needed: none when buying all, and never a material set to buy. */
function spendableStock(assets, useStock = true, buyIds = []) {
  if (useStock === false) return [];
  const keep = new Set(parseBuildIds(buyIds));
  return keep.size === 0 ? assets || [] : (assets || []).filter(a => !keep.has(a.type_id));
}

/** The ticked components the pilot can actually build: a recipe exists and they hold a blueprint for it. */
function ownedBuildSet(ticked, { bpByProduct, materialsByBp }, ownedByBp) {
  const out = new Set();
  for (const id of ticked || []) {
    const t = Number(id);
    const recipe = recipeFor({ bpByProduct, materialsByBp }, t);
    const owned = recipe && (ownedByBp instanceof Map ? ownedByBp.has(recipe.bpId) : !!ownedByBp?.[recipe.bpId]);
    if (owned) out.add(t);
  }
  return out;
}

/**
 * top      [{ material_id, qty }]   the product's job materials (ME/structure already applied, whole job)
 * buildSet Set of type ids to build
 * book     { bpByProduct, materialsByBp, qtyByBp, secondsByBp }
 * pilot    { ownedByBp, timeFor(bpId, te), matMultFor(bpId), jobFee(bpId, baseMaterials, runs) → ISK }
 * have     Map type id → units already owned (optional): taken off what the jobs need, never off `top`
 * Returns { raw: [{ material_id, qty }] (still to buy; 0 = covered by stock), need: Map (required before stock), built: [{ type_id, blueprint_id, units, runs, me, te, seconds, fee }],
 *           seconds, fees }
 */
function expandBuilds(top, buildSet, book, pilot, have = new Map()) {
  const sizeOfPass = (units) => {
    const wanted = new Map();
    const used = new Map();   // what the jobs consume
    for (const m of top) wanted.set(m.material_id, (wanted.get(m.material_id) || 0) + m.qty);
    const add = (id, q) => used.set(id, (used.get(id) || 0) + q);
    const jobs = new Map();
    for (const [typeId, u] of units) {
      const recipe = recipeFor(book, typeId);
      if (!recipe) continue;
      const owned = pilot.ownedByBp instanceof Map ? pilot.ownedByBp.get(recipe.bpId) : pilot.ownedByBp?.[recipe.bpId];
      const runs = Math.max(1, Math.ceil(u / (book.qtyByBp?.[recipe.bpId] || 1)));
      const mult = IM.blueprintMeMult(owned?.me ?? 0) * (pilot.matMultFor ? pilot.matMultFor(recipe.bpId) : 1);
      for (const m of IM.jobMaterials(recipe.mats, runs, mult)) add(m.material_id, m.qty);
      jobs.set(typeId, { recipe, runs, owned });
    }
    const need = new Map(wanted);     // still to get, after stock
    const total = new Map(wanted);    // required before stock
    for (const [id, q] of used) {
      need.set(id, (need.get(id) || 0) + Math.max(0, q - (have.get(id) || 0)));
      total.set(id, (total.get(id) || 0) + q);
    }
    return { need, total, jobs };
  };

  let units = new Map();
  let state = sizeOfPass(units);
  for (let i = 0; i < MAX_PASSES; i++) {
    const next = new Map();
    for (const [id, q] of state.need) {
      if (q > 0 && buildSet.has(id) && recipeFor(book, id)) next.set(id, q);
    }
    const same = next.size === units.size && [...next].every(([id, q]) => units.get(id) === q);
    units = next;
    state = sizeOfPass(units);
    if (same) break;
  }

  const built = [];
  let seconds = 0;
  let fees = 0;
  for (const [typeId, job] of state.jobs) {
    const { recipe, runs, owned } = job;
    const te = owned?.te ?? 0;
    const sec = (book.secondsByBp?.[recipe.bpId] || 0) * runs * (pilot.timeFor ? pilot.timeFor(recipe.bpId, te) : 1 - te / 100);
    const fee = pilot.jobFee ? pilot.jobFee(recipe.bpId, recipe.mats, runs) : 0;
    seconds += sec;
    fees += fee;
    built.push({
      type_id: typeId, blueprint_id: recipe.bpId, units: units.get(typeId), runs,
      me: owned?.me ?? 0, te, seconds: sec, fee,
    });
  }
  const raw = [];
  for (const [id, qty] of state.need) if (!units.has(id)) raw.push({ material_id: id, qty });
  return { raw, need: state.total, built, seconds, fees };
}


module.exports = { chainCost, recipeChain, expandBuilds, ownedBuildSet, parseBuildIds, spendableStock };
