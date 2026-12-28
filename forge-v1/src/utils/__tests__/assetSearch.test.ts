import { describe, it, expect } from 'vitest';
import { assetMatcher, type ItemTypes } from '../assetSearch';

const types: ItemTypes = {
  groups: {
    1: ['Frigate', 'Ship'], 2: ['Assault Frigate', 'Ship'], 3: ['Rig Armor', 'Module'], 4: ['Booster', 'Implant'],
    5: ['Shield Booster', 'Module'], 6: ['Mineral', 'Material'],
  },
  items: { 10: 1, 20: 2, 30: 3, 40: 4, 50: 5, 60: 6 },
};
const names: Record<number, string> = {
  10: 'Rifter', 20: 'Wolf', 30: 'Small Trimark Armor Pump I', 40: 'Synth Blue Pill Booster', 50: 'Small Shield Booster I', 60: 'Tritanium',
};
const found = (query: string, t: ItemTypes | null = types) => {
  const matches = assetMatcher(query, t);
  return Object.keys(names).map(Number).filter((id) => matches(id, names[id]));
};

describe('assetMatcher', () => {
  it('finds items by type word', () => {
    expect(found('ships')).toEqual([10, 20]);
    expect(found('Frigates')).toEqual([10, 20]);
    expect(found('rigs')).toEqual([30]);
    expect(found('boosters')).toEqual([40]);
    expect(found('materials')).toEqual([60]);
  });

  it('otherwise matches item names', () => {
    expect(found('rift')).toEqual([10]);
    expect(found('shield booster')).toEqual([50]);
    expect(found('small')).toEqual([30, 50]);
  });

  it('matches names only until the types have loaded', () => {
    expect(found('booster', null)).toEqual([40, 50]);
    expect(found('', null)).toHaveLength(6);
  });
});
