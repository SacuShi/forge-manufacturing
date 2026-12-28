// Assets list rows. What is inside a ship (fittings, drones, cargo) hangs under that ship; everything else is
// merged by type and location.
import { ASSET_SAFETY_WRAP_TYPE_ID, assetRowKey } from './assetSafety';
import { assetMatcher, type ItemTypes } from './assetSearch';
import type { EsiAsset } from '../types';

export interface AssetRow {
  key: string;
  typeId: number;
  name: string;
  qty: number;
  locationId: number;
  isCopy: boolean;
  /** Key of the ship row this sits inside */
  parentKey?: string;
}

interface Input {
  assets: EsiAsset[];
  itemNames: Map<number, string>;
  itemTypes: ItemTypes | null;
  safetyIds: Set<number>;
  hideSafety: boolean;
  search: string;
}

export function buildAssetRows({ assets, itemNames, itemTypes, safetyIds, hideSafety, search }: Input): AssetRow[] {
  const byId = new Map(assets.map((a) => [a.item_id, a]));
  // Walk up past ships and containers to the station or structure.
  const resolveStation = (locationId: number): number => {
    const seen = new Set<number>();
    let cur = locationId;
    while (byId.has(cur) && !seen.has(cur)) { seen.add(cur); cur = byId.get(cur)!.location_id; }
    return cur;
  };
  const isShip = (typeId: number) => itemTypes?.groups[itemTypes.items[typeId]]?.[1] === 'Ship';
  // The closest ship an item is inside, however deeply it is boxed.
  const shipAround = (asset: EsiAsset): EsiAsset | undefined => {
    const seen = new Set<number>();
    let cur = byId.get(asset.location_id);
    while (cur && !seen.has(cur.item_id)) {
      if (isShip(cur.type_id)) return cur;
      seen.add(cur.item_id);
      cur = byId.get(cur.location_id);
    }
    return undefined;
  };
  const loaded = new Set(assets.map((a) => shipAround(a)?.item_id));

  // A ship with something in it gets its own row (never merged with identical hulls); so does its row key.
  const keyOf = (a: EsiAsset, locationId: number): string => {
    const ship = shipAround(a);
    const base = loaded.has(a.item_id)
      ? `${a.type_id}:${locationId}:ship${a.item_id}`
      : assetRowKey(a.type_id, locationId, !!a.is_blueprint_copy);
    return ship ? `${base}:in${ship.item_id}` : base;
  };
  const locationOf = (a: EsiAsset): number => {
    const station = resolveStation(a.location_id);
    // Asset Safety items are grouped apart from the same station's usable items (negative id = "locked in a wrap
    // at |id|"; -2004 = not yet delivered anywhere), so they can never be mistaken for, or merged with, usable stock.
    return safetyIds.has(a.item_id) ? -station : station;
  };

  const rows = new Map<string, AssetRow>();
  for (const a of assets) {
    // The wrap container itself is just the box: only what is inside it is listed.
    if (a.type_id === ASSET_SAFETY_WRAP_TYPE_ID) continue;
    if (hideSafety && safetyIds.has(a.item_id)) continue;       // the pill: view assets WITHOUT Asset Safety
    const locationId = locationOf(a);
    if (!locationId) continue;                                  // no real location data
    const key = keyOf(a, locationId);
    const prev = rows.get(key);
    if (prev) { prev.qty += a.quantity; continue; }
    // A blueprint COPY is a different thing from the original (BPO): contract-only, no market price.
    const isCopy = !!a.is_blueprint_copy;
    const baseName = itemNames.get(a.type_id) ?? `Item #${a.type_id}`;
    const ship = shipAround(a);
    rows.set(key, {
      key, typeId: a.type_id, name: isCopy ? `${baseName} (Copy)` : baseName, qty: a.quantity, locationId, isCopy,
      ...(ship ? { parentKey: keyOf(ship, locationOf(ship)) } : {}),
    });
  }

  // Search: a match keeps the ships it is inside, and a matching ship keeps everything in it.
  const matches = assetMatcher(search, itemTypes);
  const keep = new Set<string>();
  for (const row of rows.values()) {
    const chain = [row];
    for (let p = row.parentKey; p && rows.has(p); p = rows.get(p)!.parentKey) chain.push(rows.get(p)!);
    const hit = chain.findIndex((r) => matches(r.typeId, r.name));
    if (hit === 0) chain.forEach((r) => keep.add(r.key));
    else if (hit > 0) keep.add(row.key);
  }
  return [...rows.values()].filter((r) => keep.has(r.key));
}

export interface TreeRow extends AssetRow {
  depth: number;
  /** Last thing in its ship: the connecting line stops here */
  last: boolean;
}

/** Display order for one location: sorted rows, each ship followed by its contents. */
export function treeOrder(items: AssetRow[], sort: 'qty' | 'name' | 'location', dir: 1 | -1): TreeRow[] {
  const sorted = [...items].sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) * dir : b.qty - a.qty));
  const present = new Set(items.map((r) => r.key));
  const children = new Map<string | undefined, AssetRow[]>();
  for (const row of sorted) {
    const parent = row.parentKey && present.has(row.parentKey) ? row.parentKey : undefined;
    children.set(parent, [...(children.get(parent) ?? []), row]);
  }
  const out: TreeRow[] = [];
  const walk = (parent: string | undefined, depth: number) => {
    const list = children.get(parent) ?? [];
    list.forEach((row, i) => {
      out.push({ ...row, depth, last: i === list.length - 1 });
      walk(row.key, depth + 1);
    });
  };
  walk(undefined, 0);
  return out;
}
