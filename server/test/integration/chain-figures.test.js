// Chain lines must be the same figures True Profit gives for the same item and quantity.
import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { as, anonymous, login, untilWarm } from '../helpers.js';

const require = createRequire(import.meta.url);
const U = require('../harness/universe.cjs');

const region = { regionId: U.JITA_REGION, materialRegionId: U.JITA_REGION };
const near = (a, b) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));
const blueprint = (type_id, material_efficiency) => ({
  item_id: type_id, type_id, location_id: U.HUB_STATION, location_flag: 'Hangar', quantity: -1, runs: -1, material_efficiency, time_efficiency: 0,
});

const chain = async (pilot, typeId, extra = {}) =>
  (await untilWarm(() => as(pilot).post('/api/material-breakdown', { typeId, ...region, ...extra }))).body;
const cost = async (pilot, product_id, extra = {}) => {
  const { body } = await untilWarm(() => as(pilot).post('/api/true-cost', { product_id, ...region, ...extra }));
  return body.total_material_cost + body.mfg_fees.total;
};
const part = (body) => body.materials.find((m) => m.materialId === U.COMPONENT);

describe('chain figures match True Profit', () => {
  const NONE = 2101, HOLDER = 2102;
  beforeAll(async () => {
    await login(NONE);
    await login(HOLDER, { session: { blueprints: [blueprint(U.COMPONENT_BP, 10)] } });
  });

  it('prices a part as the quantity needed, bought or built', async () => {
    const m = part(await chain(NONE, U.CRUISER));
    expect(m.quantity).toBe(10);
    expect(m.buy).toBe(10 * U.hubSell[U.COMPONENT]);
    expect(near(m.build, await cost(NONE, U.COMPONENT, { me: 0, runs: 10 }))).toBe(true);
    expect(m).toMatchObject({ name: 'Test Component', canManufacture: true, blueprintOwned: false });
  });

  it('uses the ME of the blueprint you hold', async () => {
    const m = part(await chain(HOLDER, U.CRUISER));
    expect(m.blueprintOwned).toBe(true);
    expect(near(m.build, await cost(HOLDER, U.COMPONENT, { me: 10, runs: 10 }))).toBe(true);
  });

  it('counts your Build choices in the item itself', async () => {
    const body = await chain(HOLDER, U.CRUISER, { build_ids: [U.COMPONENT] });
    expect(near(body.self.build, await cost(HOLDER, U.CRUISER, { build_ids: [U.COMPONENT] }))).toBe(true);
    expect(body.self.buy).toBe(U.hubSell[U.CRUISER]);
  });

  it('keeps hauling out of the chain lines', async () => {
    const before = await chain(NONE, U.CRUISER);
    await login(NONE, { settings: { haul_enabled: true, leg1_method: 'self_haul', leg1_self_fuel: 5000 } });
    expect((await chain(NONE, U.CRUISER)).materials).toEqual(before.materials);
    await login(NONE);
  });

  it('says so when a type is not built from anything', async () => {
    expect(await chain(NONE, U.TRIT)).toMatchObject({ manufacturable: false, materials: [] });
  });

  it('needs a login', async () => {
    expect((await anonymous().post('/api/material-breakdown').send({ typeId: U.CRUISER })).status).toBe(401);
  });
});
