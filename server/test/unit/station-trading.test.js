// The AI advisor must quote the Station Trading tab's own figures.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { scanTradingOpportunities } = require('../../lib/station-trading.js');
const { createAiTools } = require('../../lib/ai-tools.js');

const entry = (sell, buy) => ({ sell, buy, sellOrders: 3, buyOrders: 3, sellQtyTop: 10, buyQtyTop: 10 });
const book = new Map([[1, entry(200, 100)], [2, entry(101, 100)]]); // item 2 loses money once fees are paid
const dbAll = async (sql) => (/FROM items/.test(sql)
  ? [{ type_id: 1, name: 'Wide' }, { type_id: 2, name: 'Thin' }]
  : [{ type_id: 1, avg_30d_volume: 100 }, { type_id: 2, avg_30d_volume: 1000 }]);

describe('advisor station trading', () => {
  it('quotes margin and ISK/day after fees, as the tab does', async () => {
    const tools = createAiTools({ dbAll, dbGet: async () => null, hubBooks: { jita: book }, security: { internalHeaders: {} } });
    const out = await tools.executeAiTool({ name: 'get_station_trading_scan', input: {} },
      { characterId: 99, req: { headers: {} }, jobs: [], blueprints: [], assets: [] });
    const result = JSON.parse(typeof out === 'string' ? out : JSON.stringify(out));
    const rates = { broker: result.broker_fee_pct / 100, tax: result.sales_tax_pct / 100 };
    const net = 200 - 100 - 100 * rates.broker - 200 * rates.broker - 200 * rates.tax;
    expect(result.results.map((r) => r.name)).toEqual(['Wide']);
    expect(result.results[0].net_per_unit).toBe(Math.round(net));
    expect(result.results[0].net_margin_pct).toBeCloseTo(net / 200 * 100, 1);
    expect(result.results[0].est_daily_isk).toBe(Math.round(net * 100 * 0.15));
  });
});

describe('ISK/day with a capital limit', () => {
  it('counts only the units the capital buys', () => {
    const opts = { activeBook: book, volMap: new Map([[1, 100]]), brokerFeeRate: 0, transactionTaxRate: 0, minMarginPct: 3 };
    expect(scanTradingOpportunities(opts).results[0].iskPerDay).toBe(100 * 15);
    expect(scanTradingOpportunities({ ...opts, capISK: 250 }).results[0].iskPerDay).toBe(100 * 2);
  });
});
