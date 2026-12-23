import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const M = createRequire(import.meta.url)('../../lib/ai-my-blueprints');
const factors = { material_factor: 0.9, time_factor: 0.5 };

describe('AI advisor: figures for owned blueprints', () => {
  it('picks the original over a better researched copy', async () => {
    const dbAll = async () => [{ blueprint_id: 1, product_id: 100 }];
    const owned = await M.ownedByProduct([
      { type_id: 1, runs: 5, material_efficiency: 10, time_efficiency: 20 },
      { type_id: 1, runs: -1, material_efficiency: 8, time_efficiency: 16 },
    ], dbAll);
    expect(owned.get(100)).toEqual({ me: 8, te: 16 });
  });

  it('redoes a profit row with the pilot factors', () => {
    const row = { material_cost: 600, profit: 400, profit_margin: 40, isk_per_hour: 400 };
    expect(M.applyToRow(row, { me: 10, te: 20 }, factors)).toMatchObject(
      { material_cost: 540, profit: 460, profit_margin: 46, isk_per_hour: 920, your_blueprint: { me: 10, te: 20 } });
  });

  it('cuts a blueprint reply to the pilot ME and TE', () => {
    const reply = { materials: [{ quantity: 100, unitCost: 5 }], sellPrice: 1000, productQuantity: 1, buildTime: 1000 };
    expect(M.applyToBlueprint(reply, { me: 10, te: 20 })).toMatchObject(
      { totalCost: 450, profit: 550, buildTime: 800, materials: [{ quantity: 90, totalCost: 450 }] });
  });
});

describe('AI advisor: the pilot\'s "I build this" choices', () => {
  const { createAiTools } = createRequire(import.meta.url)('../../lib/ai-tools');
  const ROW = { product_id: 1, product_name: 'Ship', material_cost: 600, profit: 400, profit_margin: 40, isk_per_hour: 400, sell_price: 1000, price_source: 'hub' };
  const seen = [];
  const tools = createAiTools({
    CORP_BP_USABLE_SQL: '1=1', PORT: 0, REGIONS: { 10000002: { hub: 'Jita' } }, VALID_REGIONS: [10000002],
    dbAll: async (sql) => (/FROM items/.test(sql) ? [{ type_id: 20, name: 'Big Component' }] : [ROW]),
    dbGet: async () => undefined, ensureCorpDataFresh: async () => {}, esiFetch: async () => ({ ok: true, json: async () => [] }),
    fetch: async () => ({ ok: true, json: async () => ({}) }), getItemPricesAllRegions: async () => ({}), hubBooks: {},
    resolveViewerCorpAccess: async () => ({ allowed: false }), security: {},
    yourFactors: async (_c, opts) => { seen.push(opts.buildIds); return { material_factor: 0.5, time_factor: 2, build_time_factor: 1, built: opts.buildIds.length ? [{ typeId: 20, units: 4 }] : [] }; },
  });
  const run = (buildIds) => tools.executeAiTool({ name: 'get_precomputed', input: {} },
    { characterId: 1, req: { headers: {} }, jobs: [], blueprints: [], assets: [], buildIds });

  it('re-prices a row that uses a built component, names it, and tells the advisor so', async () => {
    const r = await run([20]);
    expect(seen.at(-1)).toEqual([20]);
    expect(r.results[0]).toMatchObject({ material_cost: 300, profit: 700, your_build_choices: ['Big Component'] });
    expect(r.results[0].your_blueprint).toBeUndefined();     // no blueprint of theirs: only the build choice applies
    expect(r.note).toMatch(/your_build_choices/);
  });

  it('a blueprint reply counts built components in cost, time and profit', () => {
    const reply = { materials: [{ quantity: 100, unitCost: 5 }], totalCost: 500, sellPrice: 1000, productQuantity: 1, buildTime: 1000 };
    expect(M.applyBuildChoices(reply, { material_factor: 0.5, time_factor: 2 }, ['Big Component'])).toMatchObject(
      { totalCost: 250, profit: 750, buildTime: 2000, your_build_choices: ['Big Component'] });
  });

  it('with no choices, rows stay as listed and the note says everything is bought', async () => {
    const r = await run([]);
    expect(r.results[0]).toEqual(ROW);
    expect(r.note).toMatch(/build no components/);
  });
});
