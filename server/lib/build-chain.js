'use strict';
// What a material costs, and how long it takes, when it can either be bought or built from its own blueprint.
// ONE implementation for the pre-compute (the lists' unresearched estimate) and for "your figures" (your blueprints'
// ME/TE and your skills), so the two are compared like for like.
//
//   • A component counts at the cheaper of buying it or building it (a built component's materials count in turn).
//   • Building N units costs N / (units one run makes) runs' worth of materials, and that share of the run's time.
//   • Time: the component blueprint's own build time × that share, × your TE and skills when `timeFor` is given.
//   • ME: the blueprint's own ME (yours when you own it, else 0) scales its materials.
//
// A material with no price anywhere and no recipe has an UNKNOWN cost (null), never 0.

const IM = require('./industry-math');

const MAX_DEPTH = 10; // circular blueprint references stop here

/** Price fallback chain: sell → buy → 30-day average. Never read prices[id].buy directly. */
function resolvePrice(prices, typeId) {
  return prices[typeId]?.sell || prices[typeId]?.buy || prices[typeId]?.avg30d || 0;
}

/**
 * ctx: {
 *   prices, materialsByBp, bpByProduct,
 *   qtyByBp   {bpId: units one run makes}   (default 1)
 *   secondsByBp {bpId: base build seconds of one run}   (default: time is not counted)
 *   ownedByBp Map|object bpId → {me, te} of the best blueprint you hold   (default: none, ME 0 / TE 0)
 *   timeFor(bpId, te) → time multiplier for that blueprint (skills, TE, structure). Default: TE only.
 * }
 * Returns { cost: number|null, seconds: number, built: [{ typeId, units }] } for `quantity` units of the material.
 */
function chainCost(materialId, quantity, ctx, depth = 0) {
  const { prices, materialsByBp, bpByProduct } = ctx;
  const unit = resolvePrice(prices, materialId);
  const buyCost = unit > 0 ? unit * quantity : null;
  const bought = { cost: buyCost, seconds: 0, built: [] };
  if (depth > MAX_DEPTH) return bought;

  const subBpId = bpByProduct[materialId];
  if (!subBpId) return bought;
  const subMats = materialsByBp[subBpId] || [];
  if (subMats.length === 0) return bought;

  const share = quantity / ((ctx.qtyByBp && ctx.qtyByBp[subBpId]) || 1);   // runs' worth needed
  const owned = ctx.ownedByBp instanceof Map ? ctx.ownedByBp.get(subBpId) : ctx.ownedByBp?.[subBpId];
  const meMult = IM.blueprintMeMult(owned?.me ?? 0);
  const baseSeconds = ctx.secondsByBp?.[subBpId] || 0;
  const timeMult = ctx.timeFor ? ctx.timeFor(subBpId, owned?.te ?? 0) : 1 - (owned?.te ?? 0) / 100;

  let cost = 0;
  let seconds = baseSeconds * timeMult * share;
  const built = [{ typeId: materialId, units: quantity }];
  for (const sub of subMats) {
    const c = chainCost(sub.material_id, sub.quantity * meMult * share, ctx, depth + 1);
    if (c.cost === null) { cost = null; break; }
    cost += c.cost;
    seconds += c.seconds;
    built.push(...c.built);
  }
  const built1 = cost === null ? null : { cost, seconds, built };

  if (!built1) return bought;
  if (buyCost === null) return built1;
  return built1.cost < buyCost ? built1 : bought;
}

/** Cost only, in the argument order the pre-compute and its tests have always used. */
function calculateMaterialCostSync(materialId, quantity, prices, materialsByBp, bpByProduct, qtyByBp = {}) {
  return chainCost(materialId, quantity, { prices, materialsByBp, bpByProduct, qtyByBp }).cost;
}

/**
 * A product's whole recipe for one run: material cost (null if any material is unpriced), the seconds spent building
 * the components you'd build (NOT the product's own time), and which components those are.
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

module.exports = { resolvePrice, chainCost, calculateMaterialCostSync, recipeChain };
