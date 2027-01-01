import { describe, it, expect, inject, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { login } from '../helpers.js';

const require = createRequire(import.meta.url);
const U = require('../harness/universe.cjs');
const lookup = require('../../lib/ai-tools/lookup');

// The advisor's lookup against the real routes, so a changed reply shape shows up here.
const PILOT = 1001;
const items = [{ type_id: 34, name: 'Tritanium' }];
const tool = lookup({
  dbAll: async (_sql, ids) => items.filter((i) => ids.includes(i.type_id)),
  dbGet: async () => undefined,
  esiFetch: async (url) => (url.includes('60003760') ? { ok: true, json: async () => ({ name: 'Jita IV - Moon 4' }) } : { ok: false }),
  selfFetch: (route, opts = {}) => fetch(inject('baseUrl') + route, { ...opts, headers: { ...opts.headers, 'x-test-char': String(PILOT) } }),
  keepstarAccess: async () => false,
  KS_DENIED: 'no access',
});
const req = { headers: { authorization: 'Bearer test' }, body: {} };
const ask = (input, assets = [], blueprints = []) =>
  tool.lookup_my_data({ input }, { characterId: PILOT, req, assets, blueprints, buildIds: [] });

describe('advisor lookup', () => {
  beforeAll(() => login(PILOT));

  it('searches every asset stack, with its place, a page at a time', async () => {
    const assets = [
      { type_id: 34, item_id: 1, quantity: 5, location_id: 60003760 },
      { type_id: 34, item_id: 2, quantity: 7, location_id: 1 },   // inside stack 1, so in the same station
      ...Array.from({ length: 25 }, (_, i) => ({ type_id: 1000 + i, item_id: 100 + i, quantity: 1, location_id: 30000142 })),
    ];
    expect((await ask({ section: 'assets', search: 'trit' }, assets)).rows).toEqual([{ name: 'Tritanium', quantity: 12, location: 'Jita IV - Moon 4' }]);
    const second = await ask({ section: 'assets', page: 2 }, assets);
    expect([second.total_rows, second.pages, second.rows.length]).toEqual([26, 2, 6]);
    expect((await ask({ section: 'assets', location: 'moon 4' }, assets)).total_rows).toBe(1);
  });

  it('reads the queue, research, appraisal, setup and saved PI plans from the site routes', async () => {
    const queue = await ask({ section: 'queue' });
    expect(queue.error).toBeUndefined();
    expect(Array.isArray(queue.jobs)).toBe(true);

    const bpo = [{ type_id: U.BLUEPRINT, runs: -1, material_efficiency: 0 }];
    const research = await ask({ section: 'research' }, [], bpo);
    expect(research.error).toBeUndefined();
    expect(Array.isArray(research.rows)).toBe(true);

    const appraisal = await ask({ section: 'appraise', items: [{ name: 'Tritanium', qty: 10 }] });
    expect(appraisal.rows?.[0] ?? appraisal.error).toBeTruthy();

    const setup = await ask({ section: 'setup' });
    expect(setup.industry.system_name).toBe('Jita');
    expect(Array.isArray(setup.refining_locations)).toBe(true);

    expect(Array.isArray((await ask({ section: 'pi_plans' })).saved_plans)).toBe(true);
  });

  it('says why instead of answering when it cannot', async () => {
    expect((await ask({ section: 'corp_assets' })).error).toBeTruthy();
    expect((await ask({ section: 'corp_jobs' })).error).toBeTruthy();
    expect((await ask({ section: 'appraise', hub: 'keepstar', items: [{ name: 'Tritanium' }] })).error).toBe('no access');
    expect((await ask({ section: 'pi_planner' })).error).toMatch(/region/);
    expect((await ask({ section: 'toString' })).error).toMatch(/Unknown section/);
  });
});
