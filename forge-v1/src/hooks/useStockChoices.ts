/**
 * Which of your stock FORGE may count: all of it (default), none of it, or everything except materials you have set
 * aside. Set on the Components page; the item panel and Queue Planner read the same choice. Kept in this browser only.
 */
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { ItemDetailApiResponse } from '../types';
import { parseChoices } from './useBuildChoices';

const STORE_KEY = 'forge.stockChoices.v1';
const OLD_KEY = 'forge.componentQty.v1';   // held the first "Use my stock" tickbox

interface Choices { useStock: boolean; buyIds: readonly number[] }

const DEFAULT: Choices = { useStock: true, buyIds: [] };
const listeners = new Set<() => void>();
let current: Choices | null = null;

function parse(raw: string | null, oldRaw: string | null = null): Choices {
  try {
    const v = JSON.parse(raw ?? oldRaw ?? 'null') as Partial<Choices> | null;
    return { useStock: v?.useStock !== false, buyIds: raw ? parseChoices(JSON.stringify(v?.buyIds ?? [])) : [] };
  } catch { return DEFAULT; }
}

function read(): Choices {
  if (current) return current;
  try { current = parse(localStorage.getItem(STORE_KEY), localStorage.getItem(OLD_KEY)); } catch { current = DEFAULT; }
  return current;
}

function write(next: Choices): void {
  current = next;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(next)); } catch { /* not saved, still applied this visit */ }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORE_KEY) return;
    current = parse(e.newValue);
    l();
  };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(l); window.removeEventListener('storage', onStorage); };
}

export function useStockChoices() {
  const { useStock, buyIds } = useSyncExternalStore(subscribe, read, () => DEFAULT);
  const set = useMemo(() => new Set(buyIds), [buyIds]);
  /** Whether your stock of this material counts. */
  const uses = useCallback((typeId: number) => useStock && !set.has(typeId), [useStock, set]);
  const setUseStock = useCallback((on: boolean) => write({ ...read(), useStock: on }), []);
  const setBuy = useCallback((typeId: number, buy: boolean) => {
    const rest = read().buyIds.filter((id) => id !== typeId);
    write({ ...read(), buyIds: buy ? [...rest, typeId].sort((a, b) => a - b) : rest });
  }, []);
  const clearBuy = useCallback(() => write({ ...read(), buyIds: [] }), []);
  return useMemo(() => ({ useStock, buyIds, uses, setUseStock, setBuy, clearBuy, key: `${useStock}:${buyIds.join(',')}` }),
    [useStock, buyIds, uses, setUseStock, setBuy, clearBuy]);
}

/** The item panel's materials with only the stock you are willing to use counted. */
export function applyStockChoices<T extends ItemDetailApiResponse | null | undefined>(detail: T, uses: (typeId: number) => boolean): T {
  if (!detail?.buildInfo?.materials) return detail;
  const materials = detail.buildInfo.materials.map((m) => (uses(m.materialId) ? m : { ...m, have: 0 }));
  return { ...detail, buildInfo: { ...detail.buildInfo, materials } };
}

/** Test hook: forget the in-memory copy so the next read goes back to storage. */
export function resetStockChoicesForTest(): void { current = null; }
