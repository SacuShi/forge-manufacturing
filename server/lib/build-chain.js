'use strict';
// What a material costs, and how long it takes, when it can either be bought or built from its own blueprint.
// ONE implementation for the pre-compute (the lists' baseline estimate) and for "your figures" (your build ticks,
// your blueprints' ME/TE and your skills), so the two are compared like for like.
//
//   • DEFAULT = BUY every component at its market price. A component is built only when its type id is in
//     `ctx.buildSet` (the user's "I build this" ticks, remembered per component) and it has a recipe. A built
//     component's own materials follow the same rule in turn, to any depth.
//   • `ctx.mode === 'cheapest'` keeps the old rule (each component at the cheaper of buy or build) for the buy-vs-build
//     tooltip hint and for the original unit tests; ticks still force a build in that mode.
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
 *   mode      'buy' (default) | 'cheapest'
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
  if (!forced && ctx.mode !== 'cheapest' && buyCost !== null) return bought;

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
  const built1 = cost === null ? null : { cost, seconds, built };

  if (!built1) return bought;                 // inputs unpriced: building can't be costed, so it is bought
  if (buyCost === null || forced) return built1;
  return built1.cost < buyCost ? built1 : bought;   // 'cheapest' mode only
}

/** Cost only, with the old "cheapest of buy or build" rule, in the argument order the pre-compute tests have always used. */
function calculateMaterialCostSync(materialId, quantity, prices, materialsByBp, bpByProduct, qtyByBp = {}) {
  return chainCost(materialId, quantity, { prices, materialsByBp, bpByProduct, qtyByBp, mode: 'cheapest' }).cost;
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

/**
 * Buy-vs-build for ONE unit of a component, for the tooltip that helps the user decide. Null when it has no recipe.
 *   { buy, build, buildSeconds }  — build is null when an input is unpriced; buy is null when the component has no price.
 * `ctx` is the same as chainCost's; the component's own inputs are bought (or built if they are ticked).
 */
function buyVsBuild(materialId, ctx) {
  if (!recipeFor(ctx, materialId)) return null;
  const unit = resolvePrice(ctx.prices, materialId);
  const asBuilt = chainCost(materialId, 1, { ...ctx, buildSet: new Set([...(ctx.buildSet || []), materialId]), mode: 'buy' });
  return {
    buy: unit > 0 ? unit : null,
    build: asBuilt.built.length > 0 ? asBuilt.cost : null,
    buildSeconds: asBuilt.built.length > 0 ? asBuilt.seconds : 0,
  };
}

module.exports = { resolvePrice, recipeFor, chainCost, calculateMaterialCostSync, recipeChain, buyVsBuild };
