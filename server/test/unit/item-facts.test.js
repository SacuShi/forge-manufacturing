// get_item_info: the advisor's source for item volume, compression and reprocessing. Checked against a tiny in-memory
// game-data table built from real values (Blue Ice, Veldspar, isotopes as of the Dec 2026 game data).
import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sqlite3 = require('sqlite3');
const { itemFacts } = require('../../lib/item-facts');
const { auditGameData, formatAudit } = require('../../lib/game-data-audit');

const db = new sqlite3.Database(':memory:');
const run = (s, p = []) => new Promise((res, rej) => db.run(s, p, (e) => (e ? rej(e) : res())));
const dbAll = (s, p = []) => new Promise((res, rej) => db.all(s, p, (e, r) => (e ? rej(e) : res(r))));

const ITEMS = [
  [16264, 'Blue Ice', 1000, 1], [28433, 'Compressed Blue Ice', 100, 1],
  [16272, 'Heavy Water', 0.4, 1], [16273, 'Liquid Ozone', 0.4, 1], [16275, 'Strontium Clathrates', 3, 1], [17887, 'Oxygen Isotopes', 0.03, 1],
  [1230, 'Veldspar', 0.1, 100], [28430, 'Compressed Veldspar', 0.001, 100], [34, 'Tritanium', 0.01, 1],
  [999, 'Mystery Rock', null, null],
];
const ICE = [[16272, 69], [16273, 35], [16275, 1], [17887, 414]];

beforeAll(async () => {
  await run('CREATE TABLE items (type_id INTEGER PRIMARY KEY, name TEXT, packaged_volume REAL, portion_size INTEGER, reprocess_skill_id INTEGER)');
  await run('CREATE TABLE item_reprocess (type_id INT, material_id INT, quantity INT, PRIMARY KEY (type_id, material_id))');
  const SKILL = { 16264: 18025, 28433: 18025, 1230: 60377, 28430: 60377 };   // Ice Processing / Simple Ore Processing
  for (const i of ITEMS) await run('INSERT INTO items VALUES (?,?,?,?,?)', [...i, SKILL[i[0]] ?? null]);
  await run("INSERT INTO items VALUES (18025,'Ice Processing',0.01,1,NULL), (60377,'Simple Ore Processing',0.01,1,NULL)");
  for (const id of [16264, 28433]) for (const [m, q] of ICE) await run('INSERT INTO item_reprocess VALUES (?,?,?)', [id, m, q]);
  for (const id of [1230, 28430]) await run('INSERT INTO item_reprocess VALUES (?,?,?)', [id, 34, 400]);
});

describe('itemFacts', () => {
  it('gives the real volume of an isotope, not a remembered one', async () => {
    const r = await itemFacts(dbAll, { name: 'Oxygen Isotopes' });
    expect(r.items[0].m3_each).toBe(0.03);
  });

  it('says an ice can be compressed and how much more fits, with the numbers behind it', async () => {
    const [ice] = (await itemFacts(dbAll, { name: 'Blue Ice' })).items;
    expect(ice.compressed_form).toMatchObject({ name: 'Compressed Blue Ice', m3_each: 100, hauls_x_more_per_m3: 10 });
    expect(ice.advice).toMatch(/can be compressed.*10x more/);
  });

  it('shows ice refined is smaller than compressed ice, and ore the other way round', async () => {
    const [ice] = (await itemFacts(dbAll, { name: 'Blue Ice' })).items;
    expect(ice.reprocessing.output_m3_per_batch).toBe(57.02);          // 69×0.4 + 35×0.4 + 414×0.03 + 1×3
    const share = Object.fromEntries(ice.reprocessing.outputs.map((o) => [o.name, o.share_of_output_m3_pct]));
    expect(share).toEqual({ 'Heavy Water': 48.4, 'Liquid Ozone': 24.6, 'Oxygen Isotopes': 21.8, 'Strontium Clathrates': 5.3 });   // each product on its own
    expect(ice.reprocessing.all_products_x_smaller_than_compressed).toBe(1.75);
    const [ore] = (await itemFacts(dbAll, { name: 'Veldspar' })).items;
    expect(ore.compressed_form.hauls_x_more_per_m3).toBe(100);
    expect(ore.reprocessing.all_products_x_smaller_than_compressed).toBeLessThan(1);   // refined Veldspar takes MORE room
  });

  it('scales outputs by the yield the pilot gave, and defaults to 100', async () => {
    const at = async (y) => (await itemFacts(dbAll, { name: 'Blue Ice', yield_pct: y })).items[0].reprocessing;
    expect((await at(undefined)).yield_pct).toBe(100);
    expect((await at(50)).output_m3_per_batch).toBe(28.51);
    expect((await at(500)).yield_pct).toBe(100);                          // out of range: ignored, not trusted
  });

  it('reports missing data as missing instead of inventing it', async () => {
    const [rock] = (await itemFacts(dbAll, { name: 'Mystery Rock' })).items;
    expect(rock.m3_each).toBeNull();
    expect(rock.reprocessing).toBeUndefined();
    expect(rock.compressed_form).toBeUndefined();
    expect((await itemFacts(dbAll, { name: 'No Such Thing' })).error).toMatch(/do not guess/);
  });

  it('copes with the reprocessing table not existing yet', async () => {
    const broken = (s, p) => (/item_reprocess/.test(s) ? Promise.reject(new Error('no such table')) : dbAll(s, p));
    const [ice] = (await itemFacts(broken, { name: 'Blue Ice' })).items;
    expect(ice.m3_each).toBe(1000);
    expect(ice.reprocessing).toBeUndefined();
  });
});

describe('refining yield from the pilot\'s skills', () => {
  const pilot = (R, Re, Op, skillId, implants = []) => ({
    skills: [{ skill_id: 3385, active_skill_level: R }, { skill_id: 3389, active_skill_level: Re }, { skill_id: skillId, active_skill_level: Op }],
    implants,
  });
  const yieldOf = async (name, p, extra = {}) => (await itemFacts(dbAll, { name, ...extra }, p)).items[0].reprocessing;

  it('matches the published numbers: 63.25% (R5, Re5, ore 0) and 69.575% (all 5) at a 50% plant', async () => {
    expect((await yieldOf('Veldspar', pilot(5, 5, 0, 60377))).yield_pct).toBe(63.25);
    expect((await yieldOf('Veldspar', pilot(5, 5, 5, 60377))).yield_pct).toBe(69.58);
  });

  it('uses the ore or ice skill that belongs to the item, and shows what it used', async () => {
    const r = await yieldOf('Blue Ice', pilot(4, 3, 2, 18025));
    expect(r.yield_pct).toBe(round2(50 * 1.12 * 1.06 * 1.04));
    expect(r.yield_basis.skills_used).toEqual({ Reprocessing: 4, 'Reprocessing Efficiency': 3, 'Ice Processing': 2 });
    expect(r.yield_basis.facility_assumed).toMatch(/NPC station/);
  });

  it('a perfect pilot in a T2-rigged nullsec Tatara with an RX-804 is 90.63%', async () => {
    const r = await yieldOf('Veldspar', pilot(5, 5, 5, 60377, [27174]), { facility: 'tatara', rig: 't2', security: 'null' });
    expect(r.yield_pct).toBe(90.63);
  });

  it('applies the structure bonus but not the security bonus when there is no rig', async () => {
    expect((await yieldOf('Veldspar', pilot(0, 0, 0, 60377), { facility: 'athanor', security: 'null' })).yield_pct).toBe(51);
  });

  it('a pilot with no skills trained gets the plain 50%', async () => {
    expect((await yieldOf('Veldspar', pilot(0, 0, 0, 60377))).yield_pct).toBe(50);
  });

  it('a yield the pilot states wins over the computed one, and without a pilot it stays at the 100% base', async () => {
    expect((await yieldOf('Veldspar', pilot(5, 5, 5, 60377), { yield_pct: 80 })).yield_pct).toBe(80);
    const none = await yieldOf('Veldspar', undefined);
    expect(none.yield_pct).toBe(100);
    expect(none.yield_basis.source).toMatch(/no pilot skills/);
  });
});
const round2 = (n) => Number(n.toFixed(2));

describe('auditGameData', () => {
  const types = {
    16264: { type_id: 16264, name: { en: 'Blue Ice' }, volume: 1000, packaged_volume: 1000, type_materials: { 16272: { material_type_id: 16272, quantity: 69 } } },
    17887: { type_id: 17887, name: { en: 'Oxygen Isotopes' }, volume: 0.03, packaged_volume: 0.03 },
  };
  const bps = { 100: { activities: { manufacturing: { time: 600, products: { 1: { type_id: 5, quantity: 2 } }, materials: { 1: { type_id: 34, quantity: 10 } } } } } };
  const base = {
    items: [{ type_id: 16264, name: 'Blue Ice', packaged_volume: 1000 }, { type_id: 17887, name: 'Oxygen Isotopes', packaged_volume: 0.5 }],
    blueprints: [{ blueprint_id: 100, product_id: 5, product_quantity: 2, build_time: 600, activity_id: 1 }],
    bpMaterials: [{ blueprint_id: 100, material_id: 34, quantity: 8 }],
    reprocess: [],
  };

  it('finds the isotope volume that is out of date, a changed recipe and missing reprocessing', () => {
    const r = auditGameData(base, types, bps);
    expect(r.volumes).toEqual([{ type_id: 17887, name: 'Oxygen Isotopes', have: 0.5, want: 0.03, used: false }]);
    expect(r.recipes[0].diffs).toEqual(['material 34: 8 → 10']);
    expect(r.reprocessing).toHaveLength(1);
    expect(formatAudit(r)).toMatch(/Differences found/);
  });

  it('is clean when the database matches the game data', () => {
    const ok = { ...base, items: [{ ...base.items[0] }, { ...base.items[1], packaged_volume: 0.03 }], bpMaterials: [{ blueprint_id: 100, material_id: 34, quantity: 10 }], reprocess: [{ type_id: 16264, material_id: 16272, quantity: 69 }] };
    const r = auditGameData(ok, types, bps);
    expect([r.volumes.length, r.recipes.length, r.reprocessing.length, r.missingBlueprints]).toEqual([0, 0, 0, 0]);
    expect(formatAudit(r)).toMatch(/Everything audited matches/);
  });
});
