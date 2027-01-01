import { useEffect, useState } from 'react';
import { apiGet } from '../api/client';
import type { ComponentCatalogue } from '../types';

// Jumping from a component part in any chain to that component on the Components page.

export const OPEN_COMPONENT = 'forge:open-component';
export const openComponent = (typeId: number) => window.dispatchEvent(new CustomEvent(OPEN_COMPONENT, { detail: typeId }));

// Which items are components: fetched once, shared by every arrow.
let ids: Promise<ReadonlySet<number>> | null = null;
const NONE: ReadonlySet<number> = new Set();

export function resetComponentIdsForTest() { ids = null; }

export function useComponentIds(): ReadonlySet<number> {
  const [set, setSet] = useState(NONE);
  useEffect(() => {
    let live = true;
    ids ??= Promise.resolve(apiGet<ComponentCatalogue>('/api/components'))
      .then((c) => new Set((c?.groups ?? []).flatMap((g) => g.items.map((i) => i.typeId))))
      .catch(() => { ids = null; return NONE; });
    void ids.then((s) => { if (live) setSet(s); });
    return () => { live = false; };
  }, []);
  return set;
}
