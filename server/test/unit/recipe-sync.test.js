// The import adds new recipes and corrects ones CCP has changed (it used to only add), without touching ones that already match.
import { describe, it, expect, beforeEach } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sqlite3 = require('sqlite3');
const { syncRecipe } = require('../../lib/recipe-sync');

let db, H;
beforeEach(async () => {
  db = new sqlite3.Database(':memory:');
  const run = (s, p = []) => new Promise((res, rej) => db.run(s, p, function (e) { e ? rej(e) : res(this); }));
  H = {
    dbRun: run,
    dbAll: (s, p = []) => new Promise((res, rej) => db.all(s, p, (e, r) => (e ? rej(e) : res(r)))),
    dbGet: (s, p = []) => new Promise((res, rej) => db.get(s, p, (e, r) => (e ? rej(e) : res(r)))),
  };
  await run('CREATE TABLE blueprints (blueprint_id INTEGER PRIMARY KEY, product_id INT, product_quantity INT, build_time INT, activity_id INT)');
  await run('CREATE TABLE blueprint_materials (blueprint_id INT, material_id INT, quantity INT, PRIMARY KEY (blueprint_id, material_id))');
});

const mats = (...pairs) => pairs.map(([type_id, quantity]) => ({ type_id, quantity }));
const mine = (id) => H.dbAll('SELECT material_id, quantity FROM blueprint_materials WHERE blueprint_id = ? ORDER BY material_id', [id]);

describe('syncRecipe', () => {
  it('adds a recipe that is not there yet', async () => {
    expect(await syncRecipe(H, 100, 1, { type_id: 5, quantity: 2 }, 600, mats([34, 10], [35, 4]))).toBe('added');
    expect(await H.dbGet('SELECT * FROM blueprints WHERE blueprint_id = 100')).toMatchObject({ product_id: 5, product_quantity: 2, build_time: 600, activity_id: 1 });
    expect(await mine(100)).toEqual([{ material_id: 34, quantity: 10 }, { material_id: 35, quantity: 4 }]);
  });

  it('leaves a recipe that already matches alone', async () => {
    await syncRecipe(H, 100, 1, { type_id: 5, quantity: 2 }, 600, mats([34, 10]));
    expect(await syncRecipe(H, 100, 1, { type_id: 5, quantity: 2 }, 600, mats([34, 10]))).toBe('same');
  });

  it('corrects build time and materials CCP changed (blueprint 60769 from the audit: 600s -> 21600s, 34 out, 2446 + 21638 in)', async () => {
    await syncRecipe(H, 60769, 1, { type_id: 60766, quantity: 1 }, 600, mats([34, 5000]));
    expect(await syncRecipe(H, 60769, 1, { type_id: 60766, quantity: 1 }, 21600, mats([2446, 1], [21638, 1]))).toBe('updated');
    expect((await H.dbGet('SELECT build_time FROM blueprints WHERE blueprint_id = 60769')).build_time).toBe(21600);
    expect(await mine(60769)).toEqual([{ material_id: 2446, quantity: 1 }, { material_id: 21638, quantity: 1 }]);
  });

  it('corrects a changed quantity, and does not touch other blueprints', async () => {
    await syncRecipe(H, 1, 1, { type_id: 5, quantity: 1 }, 100, mats([34, 10]));
    await syncRecipe(H, 2, 1, { type_id: 6, quantity: 1 }, 100, mats([34, 10]));
    expect(await syncRecipe(H, 1, 1, { type_id: 5, quantity: 1 }, 100, mats([34, 6]))).toBe('updated');
    expect(await mine(1)).toEqual([{ material_id: 34, quantity: 6 }]);
    expect(await mine(2)).toEqual([{ material_id: 34, quantity: 10 }]);
  });

  it('keeps one row per material even if the game data lists a material twice', async () => {
    await syncRecipe(H, 3, 9, { type_id: 7, quantity: 1 }, 3600, mats([34, 10], [34, 99]));
    expect(await mine(3)).toEqual([{ material_id: 34, quantity: 10 }]);
  });
});
