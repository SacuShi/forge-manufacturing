// The one LP offer valuation behind both the LP Store tab and the AI advisor.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { valueOffer } = require('../../lib/lp.js');

const offer = { type_id: 1, quantity: 10, lp_cost: 1000, isk_cost: 500 };
const prices = { 1: { buy: 200, sell: 250 }, 2: { buy: 40, sell: 50 } };
const getPrice = (id) => prices[id] || { buy: 0, sell: 0 };

describe('valueOffer', () => {
  it('takes sales tax off the revenue and the required items off the profit', () => {
    const v = valueOffer(offer, [{ req_type_id: 2, quantity: 4, req_name: 'Tag' }], getPrice, 0.1);
    expect(v.revenue).toBe(1800);
    expect(v.req_cost).toBe(200);
    expect(v.net_isk).toBe(1800 - 500 - 200);
    expect(v.isk_per_lp).toBe(1.1);
    expect(v.req_unpriced).toBe(false);
  });

  it('flags a required item nobody sells instead of counting it as free', () => {
    const v = valueOffer(offer, [{ req_type_id: 3, quantity: 1 }], getPrice, 0.1);
    expect(v.req_unpriced).toBe(true);
    expect(v.required_items[0]).toMatchObject({ type_id: 3, name: 'Item 3', unit_price: 0 });
  });
});
