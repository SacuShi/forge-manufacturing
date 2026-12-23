/**
 * "I build this" ticks, remembered PER COMPONENT (its type id) in this browser only (localStorage, no server copy).
 * Every component is BOUGHT unless it is in this set. The item panel, True Profit and the lists all read the same set,
 * so a tick made anywhere shows everywhere straight away (and in other tabs of the same browser).
 */
import { useCallback, useMemo, useSyncExternalStore } from 'react';

export const BUILD_CHOICES_KEY = 'forge.buildChoices.v1';

type Listener = () => void;
const listeners = new Set<Listener>();
let current: readonly number[] | null = null;   // sorted type ids; read lazily so a blocked localStorage never throws

export function parseChoices(raw: string | null): number[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return [...new Set(v.filter((n): n is number => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
  } catch { return []; }
}

function read(): readonly number[] {
  if (current) return current;
  let raw: string | null = null;
  try { raw = localStorage.getItem(BUILD_CHOICES_KEY); } catch { /* private mode / blocked: choices just last this visit */ }
  current = parseChoices(raw);
  return current;
}

function write(next: readonly number[]): void {
  current = next;
  try { localStorage.setItem(BUILD_CHOICES_KEY, JSON.stringify(next)); } catch { /* not saved, still applied this visit */ }
  listeners.forEach((l) => l());
}

function subscribe(l: Listener): () => void {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== BUILD_CHOICES_KEY) return;
    current = parseChoices(e.newValue);
    l();
  };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(l); window.removeEventListener('storage', onStorage); };
}

export interface BuildChoices {
  /** Component type ids you build (sorted). Empty = everything is bought. */
  ids: readonly number[];
  has: (typeId: number) => boolean;
  set: (typeId: number, build: boolean) => void;
  /** Changes whenever the choices do: use it as a request / memo key. */
  key: string;
}

export function useBuildChoices(): BuildChoices {
  const ids = useSyncExternalStore(subscribe, read, () => []);
  const lookup = useMemo(() => new Set(ids), [ids]);
  const has = useCallback((typeId: number) => lookup.has(typeId), [lookup]);
  const set = useCallback((typeId: number, build: boolean) => {
    const cur = read();
    const on = cur.includes(typeId);
    if (build === on) return;
    write(build ? [...cur, typeId].sort((a, b) => a - b) : cur.filter((id) => id !== typeId));
  }, []);
  return useMemo(() => ({ ids, has, set, key: ids.join(',') }), [ids, has, set]);
}

/** Test hook: forget the in-memory copy so the next read goes back to storage. */
export function resetBuildChoicesForTest(): void { current = null; }
