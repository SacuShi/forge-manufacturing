'use strict';
// "Your BP" figures on the profit lists: how much your blueprint, skills and structure change a row's material cost and
// build time. The row keeps the list's own prices (a component counts at the cheaper of building or buying it, exactly
// as the pre-compute does), so an owned row and an unowned one are compared like for like.

const IM = require('./industry-math');
const { dbAll } = require('./db');
const { calculateMaterialCostSync } = require('./precompute');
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

module.exports = { listUnitCost, materialFactor };
