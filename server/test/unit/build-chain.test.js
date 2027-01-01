import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chainCost, recipeChain, expandBuilds, ownedBuildSet } = require('../../lib/build-chain');
const { chainFactors } = require('../../lib/list-figures');

// Product P (blueprint 100) needs 10 × component C (type 20) and 5 × mineral M (type 30).
// C's blueprint (900) makes 100 per run from 1000 × M and 2 × part Q (type 40), taking 1000 s.
// Q's blueprint (910) makes 1 per run from 10 × M, taking 60 s.
const book = {
  prices: { 20: { sell: 1000 }, 30: { sell: 5 }, 40: { sell: 200 } },   // C costs 1000 to buy, ~50+4 to build
  materialsByBp: {
    900: [{ material_id: 30, quantity: 1000 }, { material_id: 40, quantity: 2 }],
    910: [{ material_id: 30, quantity: 10 }],
  },
  bpByProduct: { 20: 900, 40: 910 },
  qtyByBp: { 900: 100, 910: 1 },
  secondsByBp: { 900: 1000, 910: 60 },
};
const top = [{ material_id: 20, quantity: 10 }, { material_id: 30, quantity: 5 }];

describe('every component is bought by default', () => {
  it('costs the top-level materials at their price and adds no build time, even when building is far cheaper', () => {
    const r = recipeChain(top, book);
    expect(r.cost).toBe(10 * 1000 + 5 * 5);
    expect(r.seconds).toBe(0);
    expect(r.built).toEqual([]);
  });
  it('a ticked component builds regardless of price, and says so', () => {
    const dear = { ...book, prices: { ...book.prices, 20: { sell: 1 } } };   // buying is cheaper, but the pilot ticked build
    const r = chainCost(20, 10, { ...dear, buildSet: new Set([20]) });
    expect(r.built.map(b => b.typeId)).toEqual([20]);
    // 10 units = 0.1 run: 100 × M(5) + 0.2 × Q(200)
    expect(r.cost).toBeCloseTo(100 * 5 + 0.2 * 200, 10);
  });
  it('an unpriced component with a recipe is costed by building it (the only way to know)', () => {
    const noPrice = { ...book, prices: { 30: { sell: 5 }, 40: { sell: 200 } } };
    expect(chainCost(20, 10, noPrice).cost).toBeCloseTo(100 * 5 + 40, 10);
  });
  it('an unpriced material with no recipe is unknown, never free', () => {
    expect(chainCost(99, 3, book).cost).toBeNull();
  });
});

describe('a built component: cost, time, ME and cascade', () => {
  const ticked = (...ids) => ({ ...book, buildSet: new Set(ids) });
  it('adds its materials and its share of the run time', () => {
    const r = recipeChain(top, ticked(20));
    expect(r.cost).toBeCloseTo(100 * 5 + 0.2 * 200 + 5 * 5, 10);
    expect(r.seconds).toBeCloseTo(1000 * 0.1, 10);          // 10 of the 100 units one run makes
  });
  it('uses the ME and TE of YOUR blueprint for the component', () => {
    const ownedByBp = new Map([[900, { me: 10, te: 20 }]]);
    const r = recipeChain(top, { ...ticked(20), ownedByBp });
    expect(r.cost).toBeCloseTo((100 * 5 + 0.2 * 200) * 0.9 + 25, 10);
    expect(r.seconds).toBeCloseTo(100 * 0.8, 10);
  });
  it('cascades: a built component\'s own input is bought unless it is ticked too', () => {
    const only = recipeChain(top, ticked(20));
    const both = recipeChain(top, ticked(20, 40));
    // Q: 0.2 units bought at 200 = 40, or built from 10 × M each = 0.2 × 50 = 10, in 0.2 × 60 s
    expect(only.cost - both.cost).toBeCloseTo(40 - 10, 10);
    expect(both.seconds - only.seconds).toBeCloseTo(0.2 * 60, 10);
    expect(both.built.map(b => b.typeId).sort()).toEqual([20, 40]);
  });
  it('building something the pilot did not tick leaves the others alone', () => {
    expect(recipeChain(top, ticked(40)).cost).toBe(10 * 1000 + 25);   // Q is not used by the product directly
  });
});

describe('only components you can build are built', () => {
  it('drops ticked components whose blueprint you do not hold', () => {
    const set = ownedBuildSet([20, 40, 30], book, new Map([[900, { me: 0, te: 0 }]]));
    expect([...set]).toEqual([20]);                     // 40 has no blueprint of yours, 30 has no recipe at all
    expect([...ownedBuildSet([20], book, new Map())]).toEqual([]);
  });
});

describe('list figures for your build choices', () => {
  const mats = top;
  const args = { base: book, materials: mats, materialMult: 1, ownSeconds: 7200, ownTimeMult: 1, ownedByBp: new Map() };
  it('with no ticks the figures equal the all-bought baseline', () => {
    const f = chainFactors({ ...args, buildSet: new Set() });
    expect(f.material_factor).toBe(1);
    expect(f.time_factor).toBe(1);
    expect(f.built).toEqual([]);
  });
  it('a ticked component changes the cost and adds its build time to the total behind ISK/hr', () => {
    const f = chainFactors({ ...args, buildSet: new Set([20]) });
    expect(f.material_factor).toBeCloseTo((100 * 5 + 40 + 25) / 10025, 10);
    expect(f.time_factor).toBeCloseTo((7200 + 100) / 7200, 10);   // 100 s of component time on a 2 h product run
    expect(f.build_time_factor).toBe(1);                          // the "build time" column stays the product's own run
    expect(f.built.map(b => b.typeId)).toEqual([20]);
  });
});

describe('True Profit: whole component jobs', () => {
  const pilot = (extra = {}) => ({ ownedByBp: new Map([[900, { me: 10, te: 0 }], [910, { me: 0, te: 0 }]]), timeFor: (_b, te) => 1 - te / 100, jobFee: () => 1000, ...extra });
  const jobTop = [{ material_id: 20, qty: 250 }, { material_id: 30, qty: 5 }];
  it('rounds the component up to whole runs, applies your ME, adds fees and time', () => {
    const r = expandBuilds(jobTop, new Set([20]), book, pilot());
    expect(r.built).toHaveLength(1);
    expect(r.built[0]).toMatchObject({ type_id: 20, units: 250, runs: 3, me: 10 });
    const raw = Object.fromEntries(r.raw.map(x => [x.material_id, x.qty]));
    expect(raw[30]).toBe(5 + Math.ceil(1000 * 3 * 0.9));
    expect(raw[40]).toBe(Math.ceil(2 * 3 * 0.9));
    expect(r.seconds).toBe(3000);
    expect(r.fees).toBe(1000);
    expect(raw[20]).toBeUndefined();                    // the component itself is no longer bought
  });
  it('cascades, and one component needed twice is a single job for the combined units', () => {
    // Q (40) is wanted by C's job AND directly by the product; both are built
    const r = expandBuilds([...jobTop, { material_id: 40, qty: 7 }], new Set([20, 40]), book, pilot());
    const q = r.built.find(b => b.type_id === 40);
    expect(r.built).toHaveLength(2);
    expect(q.units).toBe(7 + Math.ceil(2 * 3 * 0.9));
    expect(q.runs).toBe(q.units);
    expect(r.fees).toBe(2000);
  });
  it('nothing ticked buys everything', () => {
    const r = expandBuilds(jobTop, new Set(), book, pilot());
    expect(r.built).toEqual([]);
    expect(r.raw).toEqual(jobTop);
  });
});

describe('stock you already own', () => {
  // P = 10 × C + 100 × T; C is built from 50 × Y.
  const book = {
    bpByProduct: { 2: 200 },
    materialsByBp: { 200: [{ material_id: 35, quantity: 50 }] },
    qtyByBp: { 200: 1 },
  };
  const top = [{ material_id: 1, qty: 1 }];
  const withProduct = {
    ...book, bpByProduct: { 1: 100, 2: 200 }, qtyByBp: { 100: 1, 200: 1 },
    materialsByBp: { ...book.materialsByBp, 100: [{ material_id: 2, quantity: 10 }, { material_id: 34, quantity: 100 }] },
  };
  const run = (have) => expandBuilds(top, new Set([1, 2]), withProduct, { ownedByBp: new Map() }, have);
  const raw = (r) => Object.fromEntries(r.raw.map((l) => [l.material_id, l.qty]));

  it('comes off an ingredient only', () => {
    const r = run(new Map([[34, 40]]));
    expect(raw(r)).toEqual({ 34: 60, 35: 500 });
    expect(r.need.get(34)).toBe(100);
  });
  it('means fewer of a sub-part are built', () => {
    expect(raw(run(new Map([[2, 4]])))).toEqual({ 34: 100, 35: 300 });
  });
  it('covering a sub-part leaves it on the list with nothing to buy', () => {
    const r = run(new Map([[2, 10]]));
    expect(raw(r)).toEqual({ 2: 0, 34: 100 });
    expect(r.need.get(2)).toBe(10);
  });
  it('never reduces what you asked for', () => {
    expect(run(new Map([[1, 5]])).built.find((b) => b.type_id === 1).units).toBe(1);
  });
});
