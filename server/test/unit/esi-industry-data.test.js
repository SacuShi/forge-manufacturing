// Requests arriving while a download is running must wait for it, not start their own.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esi = require('../../lib/esi');

const calls = [];
let failNext = false;
esi.esiFetch = async (url) => {
  calls.push(url);
  await new Promise((resolve) => setTimeout(resolve, 10));
  if (failNext) { failNext = false; return { ok: false, status: 502 }; }
  const body = url.includes('/industry/systems/') ? [{ solar_system_id: 1, cost_indices: [{ activity: 'manufacturing', cost_index: 0.05 }] }]
    : url.includes('/universe/names/') ? [{ category: 'solar_system', id: 1, name: 'Here' }]
    : [{ type_id: 34, adjusted_price: 4 }];
  return { ok: true, json: async () => body };
};
const { fetchAdjustedPrices, fetchCostIndices, fetchActivityCostIndices } = require('../../lib/esi-industry-data');
const asked = (part) => calls.filter((url) => url.includes(part)).length;

describe('ESI industry data downloads', () => {
  it('downloads the adjusted prices once for simultaneous requests, and retries after a failure', async () => {
    failNext = true;
    const failed = await Promise.allSettled([fetchAdjustedPrices(), fetchAdjustedPrices()]);
    expect(failed.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(await Promise.all([fetchAdjustedPrices(), fetchAdjustedPrices()])).toEqual([{ 34: 4 }, { 34: 4 }]);
    expect(asked('/markets/prices/')).toBe(2);   // the failed one and the retry
  });

  it('downloads the cost indices and names once for simultaneous requests', async () => {
    await Promise.all([fetchCostIndices(), fetchActivityCostIndices(), fetchCostIndices()]);
    expect([asked('/industry/systems/'), asked('/universe/names/')]).toEqual([1, 1]);
  });
});
