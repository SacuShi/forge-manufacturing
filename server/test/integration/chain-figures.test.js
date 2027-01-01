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

  it('builds a part with your manufacturing structure even under a reaction', async () => {
    const PILOT = 2103;
    await login(PILOT, { settings: { structure_type_id: 35825 } });   // Raitaru: 1% material bonus
    const m = part(await chain(PILOT, U.REACTED));
    expect(near(m.build, await cost(PILOT, U.COMPONENT, { runs: 10 }))).toBe(true);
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

describe('component list', () => {
  beforeAll(() => login(2201));

  it('lists components under their group, and nothing that is not one', async () => {
    const res = await as(2201).get('/api/components');
    expect(res.status).toBe(200);
    const t2 = res.body.groups.find((g) => g.label === 'Advanced (T2)');
    expect(t2.items).toContainEqual({ typeId: U.COMPONENT, name: 'Test Component', blueprintId: U.COMPONENT_BP });
    expect(JSON.stringify(res.body)).not.toContain('Tritanium');
  });
});

describe('shopping list', () => {
  const PILOT = 2202, WITH_STOCK = 2203;
  const stack = (type_id, quantity) => ({ item_id: type_id + quantity, type_id, quantity, location_id: U.HUB_STATION, location_flag: 'Hangar', is_singleton: false });
  const list = async (pilot, items, extra = {}) =>
    (await untilWarm(() => as(pilot).post('/api/shopping-list', { items, ...region, ...extra }))).body;
  const lines = (b) => Object.fromEntries(b.lines.map((l) => [l.typeId, l.toBuy]));
  const parts = [{ typeId: U.COMPONENT, units: 10 }];
  const blueprints = [blueprint(U.COMPONENT_BP, 0), blueprint(U.CRUISER_BP, 0)];

  beforeAll(async () => {
    await login(PILOT, { session: { blueprints } });
    await login(WITH_STOCK, { session: { blueprints, assets: [stack(U.PYER, 200), stack(U.PYER, 300), stack(U.COMPONENT, 4)] } });
  });

  it('lists what you buy', async () => {
    const b = await list(PILOT, parts);
    expect(b.lines).toEqual([{ typeId: U.COMPONENT, name: 'Test Component', need: 10, have: 0, toBuy: 10, cost: 10000, priceScope: 'hub' }]);
    expect(b).toMatchObject({ goods: 10000, haulingHub: null, haulingJita: null, total: 10000 });
  });

  it('lists the ingredients of what you build, shared ones on one line', async () => {
    expect(lines(await list(PILOT, parts, { build_ids: [U.COMPONENT] }))).toEqual({ [U.PYER]: 500 });
    const both = await list(PILOT, [{ typeId: U.CRUISER, units: 1 }, { typeId: U.COMPONENT, units: 10 }], { build_ids: [U.CRUISER, U.COMPONENT] });
    expect(lines(both)).toEqual({ [U.TRIT]: 100, [U.PYER]: 1000 });
  });

  it('takes your stock off ingredients and parts, not off what you asked for', async () => {
    const built = await list(WITH_STOCK, parts, { build_ids: [U.COMPONENT], use_stock: true });
    expect(built.lines[0]).toMatchObject({ typeId: U.PYER, need: 500, have: 500, toBuy: 0, cost: 0 });
    expect(built).toMatchObject({ goods: 0, haulingHub: null, haulingJita: null, total: 0 });
    expect(lines(await list(WITH_STOCK, parts, { use_stock: true }))).toEqual({ [U.COMPONENT]: 10 });
    const ship = await list(WITH_STOCK, [{ typeId: U.CRUISER, units: 1 }], { build_ids: [U.CRUISER], use_stock: true });
    expect(lines(ship)).toEqual({ [U.COMPONENT]: 6, [U.TRIT]: 100 });
  });

  it('buys what you hold when you would rather not use it, and still says you hold it', async () => {
    const b = await list(WITH_STOCK, parts, { build_ids: [U.COMPONENT], use_stock: true, buy_ids: [U.PYER] });
    expect(b.lines.find((l) => l.typeId === U.PYER)).toMatchObject({ have: 0, toBuy: 500, owned: 500 });
  });

  it('shows a part you are building when some of it comes from stock, so you can choose', async () => {
    const ship = [{ typeId: U.CRUISER, units: 1 }], both = [U.CRUISER, U.COMPONENT];   // the hull needs 10 components
    const built = await list(WITH_STOCK, ship, { build_ids: both, use_stock: true });
    expect(built.lines.find((l) => l.typeId === U.COMPONENT)).toMatchObject({ have: 4, building: 6, toBuy: 0, owned: 4, cost: 0 });
    const kept = await list(WITH_STOCK, ship, { build_ids: both, use_stock: true, buy_ids: [U.COMPONENT] });
    expect(kept.lines.find((l) => l.typeId === U.COMPONENT)).toMatchObject({ have: 0, building: 10, owned: 4 });
    const own = await list(WITH_STOCK, parts, { use_stock: true });   // what you asked for is never taken off
    expect(own.lines[0].owned).toBeUndefined();
  });

  it('charges one flat haulage fee for the whole list, and none when there is nothing to buy', async () => {
    await login(WITH_STOCK, { settings: { system_id: 30000144, system_name: 'Perimeter', haul_enabled: true, leg1_method: 'self_haul', leg1_self_fuel: 5000 },
      session: { blueprints, assets: [stack(U.PYER, 500)] } });
    const two = await list(WITH_STOCK, [{ typeId: U.COMPONENT, units: 1 }, { typeId: U.CRUISER, units: 1 }], { use_stock: true });
    expect(two).toMatchObject({ haulingHub: 5000, haulingJita: null });
    expect(two.total).toBe(two.goods + 5000);
    const none = await list(WITH_STOCK, parts, { build_ids: [U.COMPONENT], use_stock: true });
    expect(none).toMatchObject({ haulingHub: null, haulingJita: null, total: 0 });
  });

  it('says which Build choices it could not use', async () => {
    const NOBP = 2204;
    await login(NOBP);
    expect((await list(NOBP, parts, { build_ids: [U.COMPONENT] })).ignoredIds).toEqual([U.COMPONENT]);
    expect((await list(PILOT, parts, { build_ids: [U.COMPONENT] })).ignoredIds).toEqual([]);
  });

  it('takes more than 100 components at once, up to 500', async () => {
    const many = (n) => Array.from({ length: n }, () => ({ typeId: U.COMPONENT, units: 1 }));
    expect(lines(await list(PILOT, many(101)))).toEqual({ [U.COMPONENT]: 101 });
    expect((await as(PILOT).post('/api/shopping-list', { items: many(501), ...region })).status).toBe(400);
  });

  it('refuses an empty list or a silly quantity', async () => {
    for (const items of [[], [{ typeId: U.COMPONENT, units: 0 }], [{ typeId: U.COMPONENT, units: 2e7 }]]) {
      expect((await as(PILOT).post('/api/shopping-list', { items, ...region })).status).toBe(400);
    }
  });
});
