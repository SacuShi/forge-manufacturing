import { useState, useEffect } from 'react';
import type { ItemTypes } from '../utils/assetSearch';

// Loaded only once the Assets tab is opened. Until then (or if it fails) the search matches names only.
export function useItemTypes(enabled: boolean): ItemTypes | null {
  const [types, setTypes] = useState<ItemTypes | null>(null);
  useEffect(() => {
    if (!enabled || types) return;
    let cancelled = false;
    fetch('/api/item-types')
      .then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json() as Promise<ItemTypes>; })
      .then((data) => { if (!cancelled && data.groups && data.items) setTypes(data); })
      .catch((e) => console.warn('useItemTypes: failed to load:', e));
    return () => { cancelled = true; };
  }, [enabled, types]);
  return types;
}
