import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chainNode } = require('../../lib/chain-figures');

// P = 10 × C + 100 × T. C is built from 50 × Y, one per run. D makes 100 per run from 7 × Y.
const P = 1, C = 2, D = 3, T = 34, Y = 35;
const book = {
  bpByProduct: { [P]: 100, [C]: 200, [D]: 300 },
  materialsByBp: {
    100: [{ material_id: C, quantity: 10 }, { material_id: T, quantity: 100 }],
    200: [{ material_id: Y, quantity: 50 }],
    300: [{ material_id: Y, quantity: 7 }],
  },
  qtyByBp: { 100: 1, 200: 1, 300: 100 },
  secondsByBp: {},
};
const priceWith = (unit) => async (lines) => {
  let total = 0;
  for (const l of lines) {
    if (!unit[l.material_id]) return null;
    total += unit[l.material_id] * l.qty;
  }
  return total;
};
const UNIT = { [T]: 4, [Y]: 16.5, [C]: 1000 };
const node = (typeId, extra = {}) => chainNode({
  typeId, book, buildSet: new Set(), price: priceWith(UNIT),
  pilot: { ownedByBp: new Map(), matMultFor: () => 1, timeFor: () => 1, jobFee: () => 0 },
  ...extra,
});
const line = (r, id) => r.materials.find(m => m.materialId === id);

describe('one chain level', () => {
  it('gives the quantity needed with its buy and build totals', async () => {
    const r = await node(P, { units: 1 });
    expect(line(r, C)).toEqual({ materialId: C, quantity: 10, buy: 10000, build: 8250 });
    expect(line(r, T)).toEqual({ materialId: T, quantity: 100, buy: 400, build: null });
    expect(r.self.build).toBe(10400);
  });
  it('uses the held blueprint ME for a part', async () => {
    const pilot = { ownedByBp: new Map([[200, { me: 10, te: 0 }]]), matMultFor: () => 1, jobFee: () => 0 };
    expect(line(await node(P, { pilot }), C).build).toBe(7425);
  });
  it('builds the parts you chose to build', async () => {
    expect((await node(P, { buildSet: new Set([C]) })).self.build).toBe(8650);
  });
  it('adds job fees to build figures', async () => {
    const pilot = { ownedByBp: new Map(), jobFee: () => 5 };
    expect(line(await node(P, { pilot }), C).build).toBe(8255);
  });
  it('rounds up to whole runs', async () => {
    const r = await node(D, { units: 150 });
    expect(r.runs).toBe(2);
    expect(line(r, Y).quantity).toBe(14);
    expect(r.units).toBe(150);
    expect(r.productQuantity).toBe(100);
  });
  it('defaults to one run of output', async () => {
    expect((await node(D)).units).toBe(100);
  });
  it('leaves a figure unknown when an input has no price', async () => {
    const r = await node(P, { price: priceWith({ [T]: 4, [C]: 1000 }) });
    expect(line(r, C).build).toBeNull();
    expect(line(r, C).buy).toBe(10000);
  });
  it('has nothing to show for a type without a recipe', async () => {
    expect(await node(T)).toBeNull();
  });
});

describe('chain prices readiness', () => {
  const { pricesReady } = require('../../lib/chain-figures');
  it('waits for Jita too when the material hub is elsewhere', () => {
    expect(pricesReady({ matRegionId: 10000043, matWarm: true, jitaLoaded: false })).toBe(false);
    expect(pricesReady({ matRegionId: 10000043, matWarm: true, jitaLoaded: true })).toBe(true);
    expect(pricesReady({ matRegionId: 10000002, matWarm: true, jitaLoaded: false })).toBe(true);
    expect(pricesReady({ matRegionId: 10000002, matWarm: false, jitaLoaded: true })).toBe(false);
  });
});
