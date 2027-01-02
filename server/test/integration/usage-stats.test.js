// Daily usage counting: one entry per signed-in character per day, and totals only on the public page.
import { describe, it, expect } from 'vitest';
import { as, anonymous } from '../helpers.js';

const stats = async () => (await anonymous().get('/api/usage-stats')).body;
const save = (id) => as(id).post('/api/industry-settings', {
  system_id: 30000142, system_name: 'Jita', structure_type_id: null, rig_ids: [], facility_tax: 0,
});

describe('usage stats', () => {
  it('counts a signed-in character once a day, and publishes totals only', async () => {
    const before = await stats();
    await save(777001);
    await save(777001);
    const after = await stats();
    expect(after.total).toBe(before.total + 1);
    expect(after.active30).toBe(before.active30 + 1);
    expect(after.days).toHaveLength(30);
    expect(after.days.at(-1).active).toBe(before.days.at(-1).active + 1);
    expect(JSON.stringify(after)).not.toContain('777001');
  });
});
