// Assets search: a type word ("ships", "rigs", "boosters") lists everything of that type; anything else matches item names.

export interface ItemTypes {
  groups: Record<string, [group: string, category: string]>;
  items: Record<string, number>;
}

const singular = (word: string) => word.toLowerCase().replace(/ies\b/g, 'y').replace(/s\b/g, '');

// Words players use that are not the game's own group or category names.
const ALIASES: Record<string, (group: string, category: string) => boolean> = {
  rig: (group, category) => category === 'module' && group.startsWith('rig '),
  ammo: (_group, category) => category === 'charge',
  ore: (_group, category) => category === 'asteroid',
  pi: (_group, category) => category.startsWith('planetary'),
};

function typeMatcher(term: string): (group: string, category: string) => boolean {
  return ALIASES[term] ?? ((group, category) =>
    category === term || group === term
    // "frigates" means every kind of frigate; only for ships, or "boosters" would also list shield boosters
    || (category === 'ship' && group.endsWith(' ' + term)));
}

export function assetMatcher(query: string, types: ItemTypes | null): (typeId: number, name: string) => boolean {
  const text = query.trim().toLowerCase();
  if (!text) return () => true;
  if (types) {
    const matches = typeMatcher(singular(text));
    const groupIds = new Set(Object.entries(types.groups)
      .filter(([, [group, category]]) => matches(singular(group), singular(category)))
      .map(([id]) => Number(id)));
    if (groupIds.size > 0) return (typeId) => groupIds.has(types.items[typeId]);
  }
  return (_typeId, name) => name.toLowerCase().includes(text);
}
