import { describe, it, expect } from 'vitest';
import { buildAssetRows, treeOrder } from '../assetTree';
import type { ItemTypes } from '../assetSearch';
import type { EsiAsset } from '../../types';

const HULK = 1, MINER = 2, DRONE = 3, CAN = 4;
const types: ItemTypes = {
  groups: { 10: ['Exhumer', 'Ship'], 20: ['Strip Miner', 'Module'], 30: ['Mining Drone', 'Drone'], 40: ['Cargo Container', 'Celestial'] },
  items: { [HULK]: 10, [MINER]: 20, [DRONE]: 30, [CAN]: 40 },
};
const names = new Map([[HULK, 'Hulk'], [MINER, 'ORE Strip Miner'], [DRONE, 'Mining Drone II'], [CAN, 'Can']]);
const asset = (item_id: number, type_id: number, location_id: number, quantity = 1): EsiAsset =>
  ({ item_id, type_id, location_id, quantity, location_flag: 'Hangar', is_singleton: true });
// A fitted Hulk, a packaged Hulk, and a loose drone, all in station 500.
const assets = [
  asset(100, HULK, 500), asset(101, MINER, 100), asset(102, MINER, 100), asset(103, CAN, 100), asset(104, DRONE, 103, 5),
  asset(105, HULK, 500), asset(106, DRONE, 500, 2),
];
const rows = (search = '', itemTypes: ItemTypes | null = types) =>
  treeOrder(buildAssetRows({ assets, itemNames: names, itemTypes, safetyIds: new Set(), hideSafety: false, search }), 'name', 1)
    .map((r) => `${'  '.repeat(r.depth)}${r.name} x${r.qty}`);

describe('asset tree', () => {
  it('hangs ship contents under their ship and merges the rest', () => {
    expect(rows()).toEqual([
      'Hulk x1', '  Can x1', '  Mining Drone II x5', '  ORE Strip Miner x2', 'Hulk x1', 'Mining Drone II x2',
    ]);
  });

  it('keeps the ship around a matching fitting', () => {
    expect(rows('strip')).toEqual(['Hulk x1', '  ORE Strip Miner x2']);
  });

  it('shows the whole fit when the ship matches', () => {
    expect(rows('ships')).toHaveLength(5);
  });

  it('stays flat until item types have loaded', () => {
    expect(rows('', null).filter((r) => r.startsWith(' '))).toHaveLength(0);
  });
});
