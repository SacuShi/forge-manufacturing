// Faults found by the January 2027 code review.
import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { as, anonymous, login, untilWarm } from '../helpers.js';

const require = createRequire(import.meta.url);
const U = require('../harness/universe.cjs');

const region = { regionId: U.JITA_REGION, materialRegionId: U.JITA_REGION };
const blueprint = (type_id) => ({
  item_id: type_id, type_id, location_id: U.HUB_STATION, location_flag: 'Hangar', quantity: -1, runs: -1, material_efficiency: 0, time_efficiency: 0,
});
const plan = async (pilot, extra = {}) => (await untilWarm(() => as(pilot).post('/api/queue-planner', { ...region, ...extra }))).body;

describe('Queue Planner', () => {
  // The planner ranks from stored profit figures, so the pre-compute must have run.
  beforeAll(async () => {
    await untilWarm(() => as(3100).post('/api/true-cost', { product_id: U.PRODUCT, ...region }));
    await anonymous().post('/api/admin/precompute').set('x-admin-key', 'test-admin-key');
    for (let i = 0; i < 120; i++) {
      const { body } = await anonymous().get('/health');
      if (body.precompute?.lastRun && !body.precompute.isRunning) return;
      await new Promise((r) => setTimeout(r, 250));
    }
  }, 60_000);

  it('gives a job to an alt who has the skills when the main pilot does not', async () => {
    const MAIN = 3101, ALT = 3102;
    await login(MAIN, { session: { skills: [], blueprints: [blueprint(U.BLUEPRINT)] } });
    const characters = [{ characterId: ALT, name: 'Alt', mfgFreeSlots: 1, skills: { [U.INDUSTRY_SKILL]: 5 } }];
    const body = await plan(MAIN, { characters });
    expect(body.recommendations.map((r) => r.blueprintId)).toContain(U.BLUEPRINT);
  });

  it('leaves a part you are building off the shopping list', async () => {
    const BUILDER = 3103;
    await login(BUILDER, { session: { blueprints: [blueprint(U.CRUISER_BP), blueprint(U.COMPONENT_BP)] } });
    const body = await plan(BUILDER, { build_ids: [U.COMPONENT] });
    const ids = body.aggregateMaterials.map((m) => m.typeId);
    expect(ids).toContain(U.PYER);
    expect(ids).not.toContain(U.COMPONENT);
  });
});

describe('Market lists and the item panel', () => {
  it('both charge self-haul fuel when you build and sell in the same system', async () => {
    const HAULER = 3104;
    await login(HAULER, { settings: { haul_enabled: 1, leg2_method: 'self_haul', leg2_self_fuel: 5_000_000 } });
    const { body } = await untilWarm(() => as(HAULER).get(`/api/top-profitable-by-skills?regionId=${U.JITA_REGION}&minVolume=0&includeRisky=true`));
    const row = body.results.find((r) => r.product_id === U.PRODUCT);
    expect(row.haul_cost_per_unit).toBeGreaterThan(0);
  });
});

describe('Station trading figures', () => {
  const PILOT = 3105;
  const scan = async (extra) => (await untilWarm(() => as(PILOT).post('/api/trading/scan', { hub: 'jita', minMarginPct: 0, minVolume: 0, ...extra }),
    (b) => b.results?.length > 0)).body;
  const pin = async (pinType, typeId) => (await as(PILOT).post('/api/ticker-prices',
    { items: [{ pinId: 'p', pinType, regionId: U.JITA_REGION, typeId }] })).body.results[0];

  beforeAll(() => login(PILOT, { session: {} }));

  it('shows the same net margin on the ticker as on the Station Trading tab', async () => {
    const [top] = (await scan({})).results;
    expect((await pin('trade_spread', top.typeId)).netMarginPct).toBeCloseTo(top.netMarginPct, 6);
    const [best] = (await scan({ minMarginPct: 3, minVolume: 50 })).results;
    expect((await pin('trade_top_hub')).topTypeId ?? null).toBe(best?.typeId ?? null);
  });
});
