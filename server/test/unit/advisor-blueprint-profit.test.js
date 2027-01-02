// The AI advisor must quote the item panel's True Profit for blueprints, not a price-minus-materials estimate.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createAiTools } = require('../../lib/ai-tools.js');

const row = (productId, profit) => ({ productId, productName: `P${productId}`, totalCost: 50, sellPrice: 60,
  profit, profitMargin: 10, buildTime: 100, your_blueprint: { me: 10, te: 20 } });
// What the panel says: item 2 is the better earner once fees are paid, item 3 cannot be priced.
const PANEL = {
  1: { profit: 5, margin: 4, isk_per_hour: 50, material_cost: 70, sell_price: 125, total_seconds: 360 },
  2: { profit: 30, margin: 20, isk_per_hour: 300, material_cost: 80, sell_price: 150, total_seconds: 360 },
};
const tools = (reply, asked = []) => createAiTools({
  dbAll: async () => [], dbGet: async () => null, security: { internalHeaders: {} },
  fetch: async () => ({ ok: true, json: async () => reply() }),
  panelFigures: async (_id, input) => { asked.push(input); return PANEL[input.product_id] ?? null; },
});
const run = (t, name, input) => t.executeAiTool({ name, input },
  { characterId: 99, req: { headers: {}, body: {} }, jobs: [], blueprints: [], assets: [] });

describe('advisor blueprint profit', () => {
  it('ranks owned blueprints on True Profit and says which rows are not', async () => {
    const asked = [];
    const out = await run(tools(() => ({ total: 3, results: [row(1, 90), row(3, 80), row(2, 20)] }), asked),
      'analyze_blueprints', { sortBy: 'profit', limit: 2 });
    expect(out.results.map((r) => [r.productId, r.profit, r.net_figures === true])).toEqual([[2, 30, true], [1, 5, true]]);
    expect(out.results[0]).toMatchObject({ profitMargin: 20, totalCost: 80, sellPrice: 150, buildTime: 360 });
    expect(asked[0]).toMatchObject({ me: 10, te: 20, runs: 1 });
  });

  it('gives True Profit for a single blueprint too', async () => {
    const out = await run(tools(() => ({ productId: 2, profit: 999, profitMargin: 90, totalCost: 10, sellPrice: 1009 })),
      'get_blueprint', { itemName: 'P2' });
    expect(out).toMatchObject({ profit: 30, profitMargin: 20, totalCost: 80, sellPrice: 150, net_figures: true });
  });
});
