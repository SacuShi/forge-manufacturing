'use strict';
// One level of a production chain, worked out the way True Profit works it out: whole runs, your ME, structure and rigs,
// your Buy | Build choices and job fees (lib/build-chain.js). Goods only: hauling is not part of a chain line.

const IM = require('./industry-math');
const { expandBuilds } = require('./build-chain');

/**
 * book, pilot, buildSet as for expandBuilds(); price = async ([{ material_id, qty }]) → goods cost, or null if unknown.
 * units = how many of `typeId` are needed (default: one run's output); me = its blueprint's ME (default: the one held).
 * Returns null when typeId has no recipe.
 */
async function chainNode({ typeId, units, me, book, buildSet, pilot, price }) {
  const bpId = book.bpByProduct[typeId];
  const mats = bpId ? book.materialsByBp[bpId] || [] : [];
  if (mats.length === 0) return null;

  const productQuantity = book.qtyByBp?.[bpId] || 1;
  const wanted = units > 0 ? units : productQuantity;
  const runs = Math.max(1, Math.ceil(wanted / productQuantity));
  const owned = pilot.ownedByBp?.get(bpId);
  const usedMe = me ?? owned?.me ?? 0;
  const mult = IM.blueprintMeMult(usedMe) * (pilot.matMultFor ? pilot.matMultFor(bpId) : 1);

  const buildCost = async (id, qty, who) => {
    if (!book.materialsByBp[book.bpByProduct[id]]?.length) return null;
    const e = expandBuilds([{ material_id: id, qty }], new Set([...buildSet, id]), book, who);
    const goods = await price(e.raw);
    return goods === null ? null : goods + e.fees;
  };

  const materials = [];
  for (const m of IM.jobMaterials(mats, runs, mult)) {
    materials.push({
      materialId: m.material_id,
      quantity: m.qty,
      buy: await price([{ material_id: m.material_id, qty: m.qty }]),
      build: await buildCost(m.material_id, m.qty, pilot),
    });
  }

  const asShown = new Map(pilot.ownedByBp);
  asShown.set(bpId, { me: usedMe, te: owned?.te ?? 0 });
  return {
    runs, units: wanted, productQuantity,
    self: {
      buy: await price([{ material_id: typeId, qty: wanted }]),
      build: await buildCost(typeId, wanted, { ...pilot, ownedByBp: asShown }),
    },
    materials,
  };
}

/** Imports are priced at Jita, so a hub elsewhere needs both loaded before any figure is whole. */
const pricesReady = ({ matRegionId, matWarm, jitaLoaded }) => matWarm && (matRegionId === 10000002 || jitaLoaded);

module.exports = { chainNode, pricesReady };
