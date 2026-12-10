import { describe, it, expect } from 'vitest';
import { as, anonymous } from '../helpers.js';

const A = 7001, B = 7002;
const URL = '/api/pi-planner/saved';
const plan = (slot, extra = {}) => ({
  slot, regionId: 10000002, targets: [{ type_id: 4051, name: 'Nitrogen Fuel Block', pi_tier: null }],
  colonySlots: 12, mode: 'balanced', ...extra,
});

describe('PI Planner saved plans', () => {
  it('needs a logged-in character', async () => {
    expect((await anonymous().get(URL)).status).toBe(401);
    expect((await anonymous().post(URL).send(plan(1))).status).toBe(401);
    expect((await anonymous().post(`${URL}/delete`).send({ slot: 1 })).status).toBe(401);
  });

  it('saves, replaces and deletes a plan, separately for each character', async () => {
    const saved = await as(A).post(URL, plan(1));
    expect(saved.status).toBe(200);
    expect(saved.body.plans).toEqual([{ ...plan(1), updatedAt: expect.any(String) }]);
    expect(saved.body.characterId).toBe(A);

    await as(A).post(URL, plan(1, { colonySlots: 30, mode: 'volume' }));
    await as(A).post(URL, plan(3));
    const mine = (await as(A).get(URL)).body.plans;
    expect(mine.map((p) => [p.slot, p.colonySlots, p.mode])).toEqual([[1, 30, 'volume'], [3, 12, 'balanced']]);

    expect((await as(B).get(URL)).body.plans).toEqual([]);
    await as(B).post(`${URL}/delete`, { slot: 1 });
    expect((await as(A).get(URL)).body.plans).toHaveLength(2);

    const after = await as(A).post(`${URL}/delete`, { slot: 1 });
    expect(after.body.plans.map((p) => p.slot)).toEqual([3]);
  });

  it('keeps to three plans and rejects bad input', async () => {
    for (const bad of [plan(0), plan(4), plan(1.5), plan(1, { targets: [] }), plan(1, { regionId: 'x' }),
      plan(1, { targets: [{ type_id: 'x', name: 'y' }] }), {}]) {
      expect((await as(B).post(URL, bad)).status).toBe(400);
    }
    expect((await as(B).get(URL)).body.plans).toEqual([]);
  });
});
