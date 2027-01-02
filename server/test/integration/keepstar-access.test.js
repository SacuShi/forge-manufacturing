// C-J6MT data is served only to characters the game lets use that structure's market.
import { describe, it, expect } from 'vitest';
import { as, anonymous } from '../helpers.js';

const CJ = 10099000;
const member = (r) => r.set('Authorization', 'Bearer cj-member');

describe('C-J6MT access', () => {
  it('refuses C-J data to anyone without access, however they ask', async () => {
    for (const req of [
      anonymous().get(`/api/prices/${CJ}`),
      anonymous().get(`/api/top-profitable?regionId=${CJ}`),
      anonymous().get(`/api/top-profitable?regionId=10000002&sourceRegionId=${CJ}`),
      anonymous().get(`/api/inter-hub-arb?buyHub=${CJ}&sellHub=10000002`),
      anonymous().get('/api/trading/jita?hub=keepstar'),
      anonymous().post('/api/appraise').send({ items: [], regionId: CJ }),
      as(4001).post('/api/trading/scan', { hub: 'keepstar' }),
      as(4001).post('/api/true-cost', { product_id: 1, regionId: 10000002, materialRegionId: CJ }),
    ]) expect((await req).status).toBe(403);
  });

  it('says no dock, and gives no pass, to a character the game refuses', async () => {
    const res = await as(4002).get('/api/can-dock-keepstar');
    expect(res.body).toEqual({ canDock: false });
    expect(String(res.headers['set-cookie'] || '')).toMatch(/forge_cj=;/);
  });

  it('gives a member a pass that works on the requests sent without a login', async () => {
    const res = await member(as(4003).get('/api/can-dock-keepstar'));
    expect(res.body).toEqual({ canDock: true });
    const pass = res.headers['set-cookie'][0];
    expect(pass).toMatch(/HttpOnly/);
    const ok = await anonymous().get(`/api/top-profitable?regionId=${CJ}`).set('Cookie', pass.split(';')[0]);
    expect(ok.status).toBe(200);
    const forged = await anonymous().get(`/api/top-profitable?regionId=${CJ}`).set('Cookie', 'forge_cj=4003.9999999999999.00');
    expect(forged.status).toBe(403);
  });

  it('hides only the C-J pins on the ticker', async () => {
    const res = await as(4001).post('/api/ticker-prices', { items: [
      { pinId: 'cj', pinType: 'price_sell', regionId: CJ, typeId: 1 },
      { pinId: 'jita', pinType: 'price_sell', regionId: 10000002, typeId: 1 },
    ] });
    expect(res.status).toBe(200);
    expect(res.body.results[0]).toEqual({ pinId: 'cj', error: 'no access' });
    expect(res.body.results[1]).not.toHaveProperty('error');
  });
});
