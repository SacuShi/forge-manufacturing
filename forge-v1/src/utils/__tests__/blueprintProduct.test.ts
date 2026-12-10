import { describe, it, expect } from 'vitest';
import { blueprintProducts } from '../blueprintProduct';
import type { EsiBlueprint } from '../../types';

const bp = (type_id: number) => ({ type_id }) as EsiBlueprint;
const names = new Map([
  [1, 'Synth Blue Pill Booster Reaction Formula'], [2, 'Synth Blue Pill Booster'],
  [3, 'Rifter Blueprint'], [4, 'Rifter'], [5, 'Odd Formula'],
]);

describe('blueprintProducts', () => {
  it("uses the server's product first", () => {
    expect(blueprintProducts([bp(1)], { 1: { productTypeId: 99 } }, names).get(1)).toBe(99);
  });
  it('falls back to the name, for blueprints and reaction formulas', () => {
    const found = blueprintProducts([bp(1), bp(3), bp(5)], {}, names);
    expect([...found]).toEqual([[1, 2], [3, 4]]);
  });
});
