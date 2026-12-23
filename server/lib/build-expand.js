'use strict';
// True Profit's side of "I build this": turns the product's job materials into the RAW materials to buy plus the
// component jobs to run, for the components the pilot ticked (and owns a blueprint for), to any depth.
//
// Unlike the lists' per-unit estimate (lib/build-chain.js), a real job is whole runs: building 2,911 units of a component
// that one run makes 1 of is 2,911 runs; one that makes 100 per run, 30 runs (rounded up, surplus unused). The same
// component needed by two parents is ONE job for the combined units, so the demand is worked out until it settles.

const IM = require('./industry-math');
const { recipeFor } = require('./build-chain');

const MAX_PASSES = 14;   // ≥ the deepest chain; stops circular blueprint references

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
 * Returns { raw: [{ material_id, qty }], built: [{ type_id, blueprint_id, units, runs, me, te, seconds, fee }],
 *           seconds, fees }
 */
function expandBuilds(top, buildSet, book, pilot) {
  const sizeOfPass = (units) => {
    const need = new Map();
    const add = (id, q) => need.set(id, (need.get(id) || 0) + q);
    for (const m of top) add(m.material_id, m.qty);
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
    return { need, jobs };
  };

  let units = new Map();
  let state = sizeOfPass(units);
  for (let i = 0; i < MAX_PASSES; i++) {
    const next = new Map();
    for (const [id, q] of state.need) {
      if (buildSet.has(id) && recipeFor(book, id)) next.set(id, q);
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
  return { raw, built, seconds, fees };
}

module.exports = { expandBuilds, ownedBuildSet };
