import { describe, it, expect } from 'vitest';
import { applyYourBpProfit, applyYourFigures } from '../yourFigures';
import { betterBlueprint } from '../blueprintChoice';
import type { EsiBlueprint, MarketItem } from '../../types';

// sells for 1000, materials 600, one hour
const row = { profitPerRun: 400, margin: 40, iskPerHour: 400, matCost: 600, buildSeconds: 3600 } as MarketItem;

describe('your figures on a market row', () => {
  it('leaves the estimate unchanged when nothing differs', () => {
    expect(applyYourFigures(row, { material_factor: 1, time_factor: 1 }))
      .toMatchObject({ profitPerRun: 400, margin: 40, iskPerHour: 400 });
  });

  it('takes your material saving off the cost and your time off the hour', () => {
    // materials 600 x 0.9 = 540, profit 460, in half an hour
    expect(applyYourFigures(row, { material_factor: 0.9, time_factor: 0.5 }))
      .toMatchObject({ profitPerRun: 460, margin: 46, iskPerHour: 920, buildTimeMinutes: 30, yourFigures: true });
  });
});

describe('which blueprint a row uses', () => {
  const bp = (runs: number, me: number, te = 0) => ({ runs, material_efficiency: me, time_efficiency: te }) as EsiBlueprint;
  it('prefers an original, then higher ME, then higher TE', () => {
    expect(betterBlueprint(bp(-1, 0), bp(10, 10))).toBe(true);
    expect(betterBlueprint(bp(10, 4), bp(10, 2))).toBe(true);
    expect(betterBlueprint(bp(10, 2, 4), bp(10, 2, 14))).toBe(false);
  });
});

describe('applyYourBpProfit', () => {
  it('redoes a blueprint list entry with your material and time factors', () => {
    const p = { profit: 400, margin: 40, iskPerHour: 400, materialCost: 600, buildTime: 3600 };
    expect(applyYourBpProfit(p, { material_factor: 0.9, time_factor: 0.5 }))
      .toMatchObject({ profit: 460, materialCost: 540, margin: 46, iskPerHour: 920, buildTime: 1800 });
  });
});
