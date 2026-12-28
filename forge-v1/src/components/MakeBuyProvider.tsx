/**
 * Collects the rows asking "make or buy?" and fetches them in batches.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type FC, type ReactNode } from 'react';
import { apiPost } from '../api/client';
import { usePanelChoices, choiceFields, choiceKey } from '../hooks/usePanelChoices';
import { MakeBuyContext, makeBuyKey, type MakeBuyItem } from '../utils/makeBuyContext';
import type { MakeOrBuy } from '../types';

const BATCH = 50;          // the server's limit
const GATHER_MS = 300;     // wait for the rest of the rows to mount
const RETRY_MS = 5000;     // hub prices still loading
const MAX_TRIES = 5;

interface Result { product_id: number; blueprint_id: number | null; make_or_buy: MakeOrBuy | null }

interface ProviderProps {
  active:           boolean;
  token:            string | null;
  regionId:         number;
  materialRegionId: number;
  settingsVersion:  number;
  children:         ReactNode;
}

const MakeBuyProvider: FC<ProviderProps> = ({ active, token: pageToken, regionId, materialRegionId, settingsVersion, children }) => {
  const panel = usePanelChoices();
  const token = panel.token ?? pageToken;
  const scope = `${regionId}.${materialRegionId}.${settingsVersion}.${choiceKey(panel)}`;
  const panelRef = useRef(panel);
  useEffect(() => { panelRef.current = panel; }, [panel]);
  const [results, setResults] = useState<ReadonlyMap<string, MakeOrBuy | null>>(new Map());
  const queue   = useRef(new Map<string, { item: MakeBuyItem; regionId: number; materialRegionId: number; tries: number }>());
  const asked   = useRef(new Set<string>());
  const timer   = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tokenRef = useRef(token);
  useEffect(() => { tokenRef.current = token; }, [token]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const flushRef = useRef<() => void>(() => {});
  const schedule = useCallback((ms: number) => {
    if (!timer.current) timer.current = setTimeout(() => flushRef.current(), ms);
  }, []);

  const flush = useCallback(async () => {
    timer.current = null;
    const first = queue.current.values().next().value;
    if (!first || !tokenRef.current) return;
    // One request per pair of hubs.
    const batch = [...queue.current]
      .filter(([, q]) => q.regionId === first.regionId && q.materialRegionId === first.materialRegionId)
      .slice(0, BATCH);
    batch.forEach(([key]) => queue.current.delete(key));
    try {
      const res = await apiPost<{ results: Result[]; prices_warm: boolean }>('/api/make-or-buy', {
        items: batch.map(([, q]) => q.item), regionId: first.regionId, materialRegionId: first.materialRegionId,
        ...choiceFields(panelRef.current),
      }, tokenRef.current);
      const done: [string, MakeOrBuy | null][] = [];
      for (const [key, q] of batch) {
        const hit = res.results.find((r) => q.item.blueprint_id
          ? r.blueprint_id === q.item.blueprint_id
          : r.product_id === q.item.product_id);
        if (!res.prices_warm && !hit?.make_or_buy && q.tries < MAX_TRIES) {
          queue.current.set(key, { ...q, tries: q.tries + 1 });
        } else {
          done.push([key, hit?.make_or_buy ?? null]);
        }
      }
      setResults((prev) => new Map([...prev, ...done]));
      if (queue.current.size) schedule(res.prices_warm ? 0 : RETRY_MS);
    } catch {
      batch.forEach(([key]) => asked.current.delete(key));   // ask again next time the row appears
      setResults((prev) => new Map([...prev, ...batch.map(([key]) => [key, null] as [string, null])]));
      if (queue.current.size) schedule(RETRY_MS);
    }
  }, [schedule]);
  useEffect(() => { flushRef.current = flush; }, [flush]);

  const request = useCallback((item: MakeBuyItem) => {
    const key = makeBuyKey(scope, item);
    if (asked.current.has(key)) return;
    asked.current.add(key);
    queue.current.set(key, { item, regionId, materialRegionId, tries: 0 });
    schedule(GATHER_MS);
  }, [scope, regionId, materialRegionId, schedule]);

  const value = useMemo(() => ({ active, scope, results, request }), [active, scope, results, request]);
  return <MakeBuyContext.Provider value={value}>{children}</MakeBuyContext.Provider>;
};

export default MakeBuyProvider;
