'use strict';
// The AI advisor's figures for blueprints the pilot owns: their ME/TE, not the unresearched estimate.

const IM = require('./industry-math');

const clamp = (v, max) => Math.max(0, Math.min(max, Number(v) || 0));

/** An original first, then the better researched copy (the same choice the app's lists make). */
function better(a, b) {
  if (!b) return true;
  if ((a.runs === -1) !== (b.runs === -1)) return a.runs === -1;
  if (a.material_efficiency !== b.material_efficiency) return a.material_efficiency > b.material_efficiency;
  return a.time_efficiency > b.time_efficiency;
}

/** blueprint type_id → { me, te } of the best copy held (ME capped at 10, TE at 20, as in game). */
function bestByBlueprint(blueprints) {
  const best = new Map();
  for (const b of blueprints || []) if (better(b, best.get(b.type_id))) best.set(b.type_id, b);
  return new Map([...best].map(([id, b]) => [id, { me: clamp(b.material_efficiency, 10), te: clamp(b.time_efficiency, 20) }]));
}

/** product type_id → { me, te } of the best copy held of the blueprint that makes it. */
async function ownedByProduct(blueprints, dbAll) {
  const best = bestByBlueprint(blueprints);
  const ids = [...best.keys()];
  const owned = new Map();
  for (let i = 0; i < ids.length; i += 900) {
    const slice = ids.slice(i, i + 900);
    const rows = await dbAll(
      `SELECT blueprint_id, product_id FROM blueprints WHERE blueprint_id IN (${slice.map(() => '?').join(',')})`, slice);
    for (const r of rows || []) {
      const b = best.get(r.blueprint_id);
      if (b) owned.set(r.product_id, b);
    }
  }
  return owned;
}

/** ME/TE alone, for when the full calculation (skills, structure, hub prices) isn't available. */
const plainFactors = ({ me, te }) => ({ material_factor: 1 - me / 100, time_factor: 1 - te / 100 });

/** Material cost, profit, margin and ISK/hr redone with the factors. `revenue` and `hours` are the estimate's. */
function redo(materialCost, profit, iskPerHour, f) {
  const revenue = profit + materialCost;
  const cost = materialCost * f.material_factor;
  const mine = revenue - cost;
  const hours = iskPerHour ? (profit / iskPerHour) * f.time_factor : 0;
  return {
    materialCost: cost,
    profit: mine,
    margin: revenue > 0 ? (mine / revenue) * 100 : 0,
    iskPerHour: hours > 0 ? mine / hours : iskPerHour,
  };
}

/** A pre-computed profit row with the pilot's figures. */
function applyToRow(row, mine, f) {
  if (row.material_cost == null || row.profit == null) return row;
  const r = redo(row.material_cost, row.profit, row.isk_per_hour, f);
  return {
    ...row,
    material_cost: r.materialCost, profit: r.profit,
    profit_margin: parseFloat(r.margin.toFixed(1)), isk_per_hour: r.iskPerHour,
    ...(mine ? { your_blueprint: mine } : {}),
  };
}

/** One strategy block of compare_markets ({ materialCost, profit, margin, iskPerHour }) with the pilot's figures. */
function applyToStrategy(s, f) {
  if (s.materialCost == null || s.profit == null) return s;
  const r = redo(s.materialCost, s.profit, s.iskPerHour, f);
  return { ...r, margin: parseFloat(r.margin.toFixed(1)) };
}

/** A get_blueprint reply (materials at ME 0) cut to the pilot's ME and TE, for one run. */
function applyToBlueprint(reply, mine) {
  if (!reply?.materials?.length) return reply;
  const materials = reply.materials.map((m) => {
    const quantity = IM.jobQuantity(m.quantity, 1, 1 - mine.me / 100);
    return { ...m, quantity, totalCost: m.unitCost * quantity };
  });
  const totalCost = materials.reduce((sum, m) => sum + m.totalCost, 0);
  const revenue = (reply.sellPrice || 0) * (reply.productQuantity || 1);
  return {
    ...reply,
    materials, totalCost,
    buildTime: Math.round(reply.buildTime * (1 - mine.te / 100)),
    profit: revenue - totalCost,
    profitMargin: revenue > 0 ? ((revenue - totalCost) / revenue) * 100 : 0,
    your_blueprint: mine,
  };
}

/** Names of the components your "I build this" ticks build, for the advisor to quote. */
async function builtNames(built, dbAll) {
  const ids = [...new Set((built || []).map(b => b.typeId))];
  if (ids.length === 0) return [];
  const rows = await dbAll(`SELECT type_id, name FROM items WHERE type_id IN (${ids.map(() => '?').join(',')})`, ids);
  const nameOf = new Map((rows || []).map(r => [r.type_id, r.name]));
  return ids.map(id => nameOf.get(id) || `Type ${id}`);
}

/** A get_blueprint reply (materials at ME 0, everything bought) with your cost, time and profit including built components. */
function applyBuildChoices(reply, f, names) {
  if (!reply?.materials?.length) return reply;
  const totalCost = reply.totalCost * f.material_factor;
  const revenue = (reply.sellPrice || 0) * (reply.productQuantity || 1);
  return {
    ...reply,
    totalCost,
    buildTime: Math.round(reply.buildTime * f.time_factor),
    profit: revenue - totalCost,
    profitMargin: revenue > 0 ? ((revenue - totalCost) / revenue) * 100 : 0,
    your_build_choices: names,
    note: 'materials lists the components as BOUGHT; totalCost, buildTime and profit count the ones named in your_build_choices as built.',
  };
}

module.exports = { builtNames, applyBuildChoices, bestByBlueprint, ownedByProduct, plainFactors, applyToRow, applyToStrategy, applyToBlueprint };
