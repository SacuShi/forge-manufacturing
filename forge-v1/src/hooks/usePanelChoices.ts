// What is picked on the item panel (pilot, implants, decryptor). Every page that shows a manufacturing figure reads
// these, so a figure is the same wherever it appears. Kept in memory for this visit.
import { useSyncExternalStore } from 'react';

export interface PanelChoices {
  /** The pilot picked on the panel; null = use the page's own login */
  token: string | null;
  /** null = the pilot's plugged-in implants; [] = none */
  implants: number[] | null;
  decryptor: string | null;
}

const EMPTY: PanelChoices = { token: null, implants: null, decryptor: null };
let current = EMPTY;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const read = () => current;

export function setPanelChoices(change: Partial<PanelChoices>): void {
  const next = { ...current, ...change };
  if (next.token === current.token && next.implants === current.implants && next.decryptor === current.decryptor) return;
  current = next;
  listeners.forEach((l) => l());
}

export const usePanelChoices = (): PanelChoices => useSyncExternalStore(subscribe, read, read);

/** Request fields for the panel's choices (implants left out = plugged in). */
export const choiceFields = (c: PanelChoices) => ({
  ...(c.implants ? { implants: c.implants } : {}),
  ...(c.decryptor ? { decryptor_type: c.decryptor } : {}),
});

/** Changes whenever the implant or decryptor choice does: part of a figure's cache key. */
export const choiceKey = (c: PanelChoices) => `${c.implants ? c.implants.join(',') : 'plugged'}|${c.decryptor ?? ''}`;

/** Test hook */
export function resetPanelChoicesForTest(): void { current = EMPTY; }
