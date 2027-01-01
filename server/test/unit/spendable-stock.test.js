import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const { spendableStock } = createRequire(import.meta.url)('../../lib/build-chain.js');
const assets = [{ type_id: 34, quantity: 5 }, { type_id: 34, quantity: 5 }, { type_id: 35, quantity: 3 }];

describe('stock you are willing to use', () => {
  it('is everything by default', () => {
    expect(spendableStock(assets)).toEqual(assets);
  });
  it('is nothing when buying all', () => {
    expect(spendableStock(assets, false)).toEqual([]);
  });
  it('leaves out the materials set to buy', () => {
    expect(spendableStock(assets, true, [34, 'junk'])).toEqual([{ type_id: 35, quantity: 3 }]);
  });
});
