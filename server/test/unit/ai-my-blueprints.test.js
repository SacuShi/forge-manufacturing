import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const M = createRequire(import.meta.url)('../../lib/ai-my-blueprints');
const factors = { material_factor: 0.9, time_factor: 0.5 };

describe('AI advisor: figures for owned blueprints', () => {
  it('picks the original over a better researched copy', async () => {
    const dbAll = async () => [{ blueprint_id: 1, product_id: 100 }];
    const owned = await M.ownedByProduct([
      { type_id: 1, runs: 5, material_efficiency: 10, time_efficiency: 20 },
      { type_id: 1, runs: -1, material_efficiency: 8, time_efficiency: 16 },
    ], dbAll);
    expect(owned.get(100)).toEqual({ me: 8, te: 16 });
  });

  it('redoes a profit row with the pilot factors', () => {
    const row = { material_cost: 600, profit: 400, profit_margin: 40, isk_per_hour: 400 };
    expect(M.applyToRow(row, { me: 10, te: 20 }, factors)).toMatchObject(
      { material_cost: 540, profit: 460, profit_margin: 46, isk_per_hour: 920, your_blueprint: { me: 10, te: 20 } });
  });

  it('cuts a blueprint reply to the pilot ME and TE', () => {
    const reply = { materials: [{ quantity: 100, unitCost: 5 }], sellPrice: 1000, productQuantity: 1, buildTime: 1000 };
    expect(M.applyToBlueprint(reply, { me: 10, te: 20 })).toMatchObject(
      { totalCost: 450, profit: 550, buildTime: 800, materials: [{ quantity: 90, totalCost: 450 }] });
  });
});
