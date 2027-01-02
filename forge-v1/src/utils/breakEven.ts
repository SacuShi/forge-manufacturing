import type { InterHubArbRow } from '../types';

/**
 * Lowest destination buy price that still covers buying the item: buy_at / (1 - sales tax).
 * The tax share is read back from the row, where net_profit = sell_into × (1 - tax) − buy_at.
 */
export function interHubBreakEven({ buy_at, sell_into, net_profit }: Pick<InterHubArbRow, 'buy_at' | 'sell_into' | 'net_profit'>): number {
  return (buy_at * sell_into) / (net_profit + buy_at);
}
