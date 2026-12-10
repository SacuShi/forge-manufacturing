/**
 * Market Opportunities rows for blueprints you own show YOUR profit, margin, ISK/hr and build time:
 * your blueprint's ME/TE, your skills, structure and rigs, at the same prices as every other row.
 * Rows you don't own keep the unresearched estimate.
 */

import { useEffect, useMemo, useState } from 'react';
import { apiPost } from '../api/client';
import { applyYourFigures, type YourFactors } from '../utils/yourFigures';
import type { MarketItem } from '../types';

const BATCH = 50;          // the server's limit
const RETRY_MS = 5000;     // hub prices still loading
const MAX_TRIES = 5;

interface Response { prices_warm: boolean; results: { blueprint_id: number | null; yours: YourFactors | null }[] }

const keyOf = (scope: string, i: MarketItem) => `${scope}|${i.blueprintId}|${i.bpMe}|${i.bpTe}`;

export function useYourFigures(
  items: MarketItem[], token: string | null, regionId: number, materialRegionId: number, settingsVersion: number,
): MarketItem[] {
  const scope = `${regionId}.${materialRegionId}.${settingsVersion}`;
  const [figures, setFigures] = useState<ReadonlyMap<string, YourFactors | null>>(new Map());
  const [attempt, setAttempt] = useState({ scope: '', n: 0 });
  const tries = attempt.scope === scope ? attempt.n : 0;

  // The next batch still to be fetched; answered rows drop out, so this walks through the whole list.
  const wanted = useMemo(
    () => items.filter((i) => i.blueprintId && !figures.has(keyOf(scope, i))).slice(0, BATCH),
    [items, figures, scope],
  );

  useEffect(() => {
    if (!token || wanted.length === 0 || tries >= MAX_TRIES) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const retry = () => { timer = setTimeout(() => setAttempt({ scope, n: tries + 1 }), RETRY_MS); };
    apiPost<Response>('/api/make-or-buy', {
      items: wanted.map((i) => ({ blueprint_id: i.blueprintId, me: i.bpMe, te: i.bpTe })), regionId, materialRegionId,
    }, token)
      .then((res) => {
        if (cancelled) return;
        if (!res.prices_warm) { retry(); return; }
        setFigures((prev) => {
          const next = new Map(prev);
          for (const i of wanted) {
            next.set(keyOf(scope, i), res.results.find((r) => r.blueprint_id === i.blueprintId)?.yours ?? null);
          }
          return next;
        });
      })
      .catch(() => { if (!cancelled) retry(); });
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [wanted, tries, token, scope, regionId, materialRegionId]);

  return useMemo(() => items.map((i) => {
    const f = i.blueprintId ? figures.get(keyOf(scope, i)) : null;
    return f ? applyYourFigures(i, f) : i;
  }), [items, figures, scope]);
}
