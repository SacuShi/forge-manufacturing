// Refining yield from the pilot's saved location + the refiner character's skills (lib/refining.js). Checked against the
// published EVE University examples, and for the rule that nothing is ever assumed when the setup is missing.
import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { initDatabase, dbRun, dbAll } = require('../../lib/db');
const R = require('../../lib/refining');
const { itemFacts } = require('../../lib/item-facts');

// Real ids from the game data
const TATARA = 35836, ATHANOR = 35835, RAITARU = 35825;
const L_RIG_T2 = 46640, L_RIG_T1 = 46639, M_ASTEROID_T2 = 46634, M_ICE_T1 = 46635;
const RX804 = 27174;
const ICE = 18025, SIMPLE_ORE = 60377;

const pilot = (R5, Re5, ore = 0, implants = [], extra = {}) => ({
  skillMap: { 3385: R5, 3389: Re5, 18025: ore, 60377: ore, 12196: 0, ...extra }, implants, skillsSource: 'session',
});
const ore = { reprocess_skill_id: SIMPLE_ORE };
const ice = { reprocess_skill_id: ICE };
const scrap = { reprocess_skill_id: null };
const npc = (plant) => ({ kind: 'npc', name: 'Jita', plant_pct: plant, tax_pct: 0 });
const structure = (type, rigs = []) => R.cleanFacility({ kind: 'structure', structure_type_id: type, rig_ids: rigs, name: 'Mine' });

describe('refineYield', () => {
  it('matches the published numbers at a 50% NPC plant: 63.25% and 69.575%', () => {
    expect(R.refineYield(npc(50), pilot(5, 5, 0), ore, null).yield_pct).toBe(63.25);
    expect(R.refineYield(npc(50), pilot(5, 5, 5), ore, null).yield_pct).toBe(69.58);
  });
  it('a worse NPC plant gives less', () => {
    expect(R.refineYield(npc(30), pilot(0, 0, 0), ore, null).yield_pct).toBe(30);
  });
  it('a perfect pilot at a T2-rigged nullsec Tatara with an RX-804 is 90.63%', () => {
    const r = R.refineYield(structure(TATARA, [L_RIG_T2]), pilot(5, 5, 5, [RX804]), ore, -0.3);
    expect(r.yield_pct).toBe(90.63);
    expect(r.rig_used).toMatch(/Reprocessing Monitor II/);
  });
  it('rig security bonus: highsec none, lowsec 6%, nullsec 12%', () => {
    const f = structure(TATARA, [L_RIG_T2]);
    expect(R.refineYield(f, pilot(0, 0, 0), ore, 0.9).yield_pct).toBe(55.91);      // 53 × 1.055
    expect(R.refineYield(f, pilot(0, 0, 0), ore, 0.3).yield_pct).toBe(59.27);      // 53 × 1.06 × 1.055
    expect(R.refineYield(f, pilot(0, 0, 0), ore, -0.5).yield_pct).toBe(62.62);     // 53 × 1.12 × 1.055
  });
  it('no rig: structure bonus only, no security bonus', () => {
    expect(R.refineYield(structure(ATHANOR), pilot(0, 0, 0), ore, -0.5).yield_pct).toBe(51);
  });
  it('an unknown system leaves the rig security bonus out and says so', () => {
    const r = R.refineYield(structure(TATARA, [L_RIG_T2]), pilot(0, 0, 0), ore, null);
    expect(r.yield_pct).toBe(55.91);
    expect(r.note).toMatch(/system is unknown/);
  });
  it('an M rig only helps its own class: an ice rig does nothing for ore', () => {
    const f = structure(ATHANOR, [M_ICE_T1]);
    expect(R.refineYield(f, pilot(0, 0, 0), ore, 0.9).yield_pct).toBe(51);
    expect(R.refineYield(f, pilot(0, 0, 0), ice, 0.9).yield_pct).toBe(52.02);       // 51 × 1.02
    expect(R.refineYield(f, pilot(0, 0, 0), ore, 0.9).rig_used).toMatch(/none/);
  });
  it('uses the ore/ice skill that belongs to the item', () => {
    const r = R.refineYield(npc(50), pilot(4, 3, 2), ice, null);
    expect(r.yield_pct).toBe(Number((50 * 1.12 * 1.06 * 1.04).toFixed(2)));
    expect(r.skills_used.ore_or_ice_skill).toBe(2);
  });
  it('scrap uses only Scrapmetal Processing, on the plant base, with no rig or structure bonus', () => {
    expect(R.refineYield(npc(50), pilot(5, 5, 0, [], { 12196: 5 }), scrap, null).yield_pct).toBe(55);
    expect(R.refineYield(structure(TATARA, [L_RIG_T2]), pilot(5, 5, 0, [], { 12196: 5 }), scrap, -0.5).yield_pct).toBe(55);
  });
});

describe('cleanFacility', () => {
  it('rejects an NPC plant outside 30-50 and an unknown structure', () => {
    expect(R.cleanFacility({ kind: 'npc', plant_pct: 20 })).toBeNull();
    expect(R.cleanFacility({ kind: 'npc', plant_pct: 55 })).toBeNull();
    expect(R.cleanFacility({ kind: 'structure', structure_type_id: 12345 })).toBeNull();
    expect(R.cleanFacility({ kind: 'dock' })).toBeNull();
  });
  it('drops rigs of the wrong size, a second rig of the same group, and anything past 3', () => {
    expect(structure(RAITARU, [L_RIG_T2])).toMatchObject({ rig_ids: [] });                    // an L rig does not fit a size-M structure
    expect(structure(ATHANOR, [M_ASTEROID_T2, 46633, M_ICE_T1]).rig_ids).toEqual([M_ASTEROID_T2, M_ICE_T1]);   // one asteroid rig only
    expect(structure(TATARA, [L_RIG_T1, L_RIG_T2]).rig_ids).toEqual([L_RIG_T1]);               // one monitor per structure
  });
  it('keeps the tax within 0-10%', () => {
    expect(R.cleanFacility({ kind: 'npc', plant_pct: 50, tax_pct: 99 }).tax_pct).toBe(10);
  });
});

describe('saved setup and yieldFor', () => {
  beforeAll(async () => {
    await initDatabase(':memory:');
    await dbRun('CREATE TABLE character_refining_settings (character_id INTEGER PRIMARY KEY, facilities TEXT NOT NULL DEFAULT \'[]\', default_index INTEGER NOT NULL DEFAULT 0, refiner_character_id INTEGER, refiner_name TEXT, updated_at TEXT)');
    await dbRun('CREATE TABLE sde_systems (system_id INTEGER PRIMARY KEY, security_status REAL)');
    await dbRun('INSERT INTO sde_systems VALUES (30002187, -0.4), (30000142, 0.9)');
    await dbRun('CREATE TABLE items (type_id INTEGER PRIMARY KEY, name TEXT, packaged_volume REAL, portion_size INTEGER, reprocess_skill_id INTEGER)');
    await dbRun('CREATE TABLE item_reprocess (type_id INT, material_id INT, quantity INT, PRIMARY KEY (type_id, material_id))');
    await dbRun("INSERT INTO items VALUES (1230,'Veldspar',0.1,100,60377),(34,'Tritanium',0.01,1,NULL)");
    await dbRun('INSERT INTO item_reprocess VALUES (1230, 34, 400)');
  });
  const session = (id) => (id === 777 ? pilot(5, 5, 5, [RX804]) : id === 1 ? pilot(0, 0, 0) : null);

  it('says what is missing instead of assuming, when nothing is saved', async () => {
    const r = await R.yieldFor(1, ore, session);
    expect(r.needs).toBe('setup');
    expect(r.yield_pct).toBeUndefined();
  });

  it('saves, cleans and reloads; the refiner character\'s skills are the ones used', async () => {
    await R.saveSetup(1, {
      facilities: [
        { kind: 'structure', name: 'Null Tatara', structure_type_id: TATARA, rig_ids: [L_RIG_T2], system_id: 30002187, tax_pct: 2 },
        { kind: 'npc', name: 'Jita 4-4', plant_pct: 50, system_id: 30000142 },
        { kind: 'npc', name: 'bad', plant_pct: 10 },
      ],
      default_index: 0, refiner_character_id: 777, refiner_name: 'Miner Alt',
    });
    const setup = await R.loadSetup(1);
    expect(setup.facilities).toHaveLength(2);            // the invalid one was dropped
    expect(setup.refiner_name).toBe('Miner Alt');
    const r = await R.yieldFor(1, ore, session);
    expect(r.yield_pct).toBe(90.63);                      // 777 is the perfect pilot, system 30002187 is nullsec
    expect(r.refiner).toBe('Miner Alt');
    expect((await R.yieldFor(1, ore, session, 'jita 4-4')).yield_pct).toBe(Number((50 * 1.15 * 1.1 * 1.1 * 1.04).toFixed(2)));
  });

  it('asks for the refiner\'s skills when FORGE has none for them, and for a real location name', async () => {
    await R.saveSetup(2, { facilities: [npc(50)], refiner_character_id: 555, refiner_name: 'Unknown Alt' });
    expect((await R.yieldFor(2, ore, session)).needs).toBe('skills');
    expect((await R.yieldFor(1, ore, session, 'nowhere')).needs).toBe('facility');
  });

  it('get_item_info uses the saved setup, and with none it gives no yield and flags the 50% default figures', async () => {
    const withSetup = (await itemFacts(dbAll, { name: 'Veldspar' }, { characterId: 1, getSession: session })).items[0].reprocessing;
    expect(withSetup.yield_pct).toBe(90.63);
    expect(withSetup.outputs[0].quantity).toBe(Number((400 * 0.9063).toFixed(2)));
    const without = (await itemFacts(dbAll, { name: 'Veldspar' }, { characterId: 99, getSession: session })).items[0].reprocessing;
    expect(without.yield_pct).toBeNull();
    expect(without.quantities_are_at_default_50_percent).toBe(true);
    expect(without.outputs[0].quantity).toBe(200);
    expect(without.yield_basis.needs).toBe('setup');
    // The item panel only: a 50% NPC station with the refiner's own skills.
    const panel = (await itemFacts(dbAll, { name: 'Veldspar' }, { characterId: 99, getSession: () => session(1), assumeNpc: true })).items[0].reprocessing;
    expect(panel.yield_basis.assumed_facility).toBe(true);
    expect(panel.yield_pct).toBe(50);
    const noSkills = (await itemFacts(dbAll, { name: 'Veldspar' }, { characterId: 99, getSession: () => ({ skillMap: {}, implants: [], skillsSource: 'session' }), assumeNpc: true })).items[0].reprocessing;
    expect(noSkills.yield_pct).toBe(50);
    // An implant picked in the panel replaces the refiner's own; ids that are not refining implants are ignored.
    const withImplant = async (implant) => (await itemFacts(dbAll, { name: 'Veldspar' }, { characterId: 99, getSession: () => session(777), assumeNpc: true, implant })).items[0].reprocessing;
    expect((await withImplant(undefined)).yield_basis.implant_pct).toBe(4);
    expect((await withImplant(0)).yield_basis.implant_pct).toBe(0);
    expect((await withImplant(RX804)).yield_pct).toBe((await withImplant(undefined)).yield_pct);
    expect((await withImplant(123)).yield_basis.implant_pct).toBe(4);
    expect((await withImplant(0)).yield_basis.implant_options.map((o) => o.name)).toEqual(['RX-801', 'RX-802', 'RX-804']);
    const noPilot = (await itemFacts(dbAll, { name: 'Veldspar' }, undefined)).items[0].reprocessing;
    expect(noPilot.yield_basis.needs).toBe('setup');
  });
});
