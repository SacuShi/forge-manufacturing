import { describe, it, expect } from 'vitest';
import { interHubBreakEven } from '../breakEven';

describe('interHubBreakEven', () => {
  it('is the price at which filling a buy order, after sales tax, just covers the purchase', () => {
    // bought at 100, sold into 200 with 4% tax: 200 * 0.96 - 100 = 92
    expect(interHubBreakEven({ buy_at: 100, sell_into: 200, net_profit: 92 })).toBeCloseTo(100 / 0.96, 6);
  });
});
