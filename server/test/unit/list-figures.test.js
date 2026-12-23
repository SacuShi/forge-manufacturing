import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { materialFactor } = require('../../lib/list-figures');
const { chainCost } = require('../../lib/build-chain');

const mats = (...pairs) => pairs.map(([material_id, quantity]) => ({ material_id, quantity }));

describe('material factor for an owned blueprint', () => {
  it('weights each material by what it costs, after the game rounds quantities up', () => {
    // 3 units at ME 10 is still 3 (2.7 rounds up); 1000 becomes 900
    const unit = { 1: 100, 2: 1 };
    expect(materialFactor(mats([1, 3], [2, 1000]), 0.9, (id) => unit[id])).toBeCloseTo((300 + 900) / (300 + 1000), 12);
  });

  it('prices a component as BOUGHT, like the list estimate, unless you ticked "I build this"', () => {
    const prices = { 10: { sell: 100 }, 11: { sell: 1 } };            // component 10 costs 100, or 5 x item 11 to build
    const book = { prices, materialsByBp: { 500: mats([11, 5]) }, bpByProduct: { 10: 500 }, qtyByBp: { 500: 1 } };
    const bought = (id) => chainCost(id, 1, book).cost;
    const built  = (id) => chainCost(id, 1, { ...book, buildSet: new Set([10]) }).cost;
    // component: 10 -> 9 units; raw: 1000 -> 900 at 1 each
    expect(materialFactor(mats([10, 10], [11, 1000]), 0.9, bought)).toBeCloseTo((900 + 900) / (1000 + 1000), 12);
    expect(materialFactor(mats([10, 10], [11, 1000]), 0.9, built)).toBeCloseTo((45 + 900) / (50 + 1000), 12);
  });

  it('says unknown when a material has no price', () => {
    expect(materialFactor(mats([1, 10]), 0.9, () => null)).toBeNull();
  });
});
