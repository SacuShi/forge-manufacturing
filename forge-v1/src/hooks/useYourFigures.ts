/**
 * The lists' baseline buys every component. Rows then show YOUR figures: the blueprint's ME/TE (product and any component
 * you build), your skills, structure and rigs, and your "I build this" ticks (useBuildChoices), at the list's own prices.
 * Rows you hold no blueprint for keep the baseline unless you ticked a component to build.
 */

import { useEffect, useMemo, useState } from 'react';
import { apiPost } from '../api/client';
import { useBuildChoices } from './useBuildChoices';
import { applyYourBpProfit, applyYourFigures, type YourFactors } from '../utils/yourFigures';
import type { BlueprintProfit, MarketItem } from '../types';

const BATCH = 50;          // the server's limit
const RETRY_MS = 5000;     // hub prices still loading
const MAX_TRIES = 5;

interface Response { prices_warm: boolean; results: { blueprint_id: number | null; yours: YourFactors | null }[] }

export interface BpRow { blueprintId?: number; listBlueprintId?: number; bpMe?: number; bpTe?: number }

/** The blueprint to calculate with: the one you own, else the list's own (ME 0 / TE 0, used when you ticked components to build). */
const idOf = (i: BpRow) => i.blueprintId ?? i.listBlueprintId;

const keyOf = (scope: string, i: BpRow) => `${scope}|${idOf(i)}|${i.bpMe ?? 0}|${i.bpTe ?? 0}`;

/** Looks up each row's factors; null until loaded, or when the row isn't a blueprint you hold. */
function useYourFactors(
  items: readonly BpRow[], token: string | null, regionId: number, materialRegionId: number, settingsVersion: number,
): (row: BpRow) => YourFactors | null {
  const choices = useBuildChoices();
  const buildIds = choices.ids;
  const scope = `${regionId}.${materialRegionId}.${settingsVersion}.${choices.key}`;
  const [figures, setFigures] = useState<ReadonlyMap<string, YourFactors | null>>(new Map());
  const [attempt, setAttempt] = useState({ scope: '', n: 0 });
  const tries = attempt.scope === scope ? attempt.n : 0;

  // The next batch still to be fetched; answered rows drop out, so this walks through the whole list.
  const wanted = useMemo(
    // Without build ticks only blueprints you hold differ from the baseline; with ticks every row can.
    () => items.filter((i) => (i.blueprintId || (buildIds.length > 0 && i.listBlueprintId)) && !figures.has(keyOf(scope, i))).slice(0, BATCH),
    [items, figures, scope, buildIds],
  );

  useEffect(() => {
    if (!token || wanted.length === 0 || tries >= MAX_TRIES) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const retry = () => { timer = setTimeout(() => setAttempt({ scope, n: tries + 1 }), RETRY_MS); };
    apiPost<Response>('/api/make-or-buy', {
      items: wanted.map((i) => ({ blueprint_id: idOf(i), me: i.bpMe ?? 0, te: i.bpTe ?? 0 })), regionId, materialRegionId,
      build_ids: buildIds,
    }, token)
      .then((res) => {
        if (cancelled) return;
        if (!res.prices_warm) { retry(); return; }
        setFigures((prev) => {
          const next = new Map(prev);
          for (const i of wanted) {
            next.set(keyOf(scope, i), res.results.find((r) => r.blueprint_id === idOf(i))?.yours ?? null);
          }
          return next;
        });
      })
      .catch(() => { if (!cancelled) retry(); });
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [wanted, tries, token, scope, regionId, materialRegionId, buildIds]);

  return useMemo(
    () => (row: BpRow) => (idOf(row) ? figures.get(keyOf(scope, row)) ?? null : null),
    [figures, scope],
  );
}

export function useYourFigures(
  items: MarketItem[], token: string | null, regionId: number, materialRegionId: number, settingsVersion: number,
): MarketItem[] {
  const factorsFor = useYourFactors(items, token, regionId, materialRegionId, settingsVersion);
  return useMemo(() => items.map((i) => {
    const f = factorsFor(i);
    return f ? applyYourFigures(i, f) : i;
  }), [items, factorsFor]);
}

/** The same for a blueprint list: `rows` is the copy of each blueprint to calculate with (keep it memoised). */
export function useYourBpProfits(
  estimates: Record<number, BlueprintProfit>, rows: readonly BpRow[],
  token: string | null, regionId: number, materialRegionId: number, settingsVersion: number,
): Record<number, BlueprintProfit> {
  // Only blueprints with an estimate have anything to adjust.
  const priced = useMemo(() => rows.filter((r) => r.blueprintId && estimates[r.blueprintId]), [rows, estimates]);
  const factorsFor = useYourFactors(priced, token, regionId, materialRegionId, settingsVersion);
  return useMemo(() => {
    const out = { ...estimates };
    for (const r of priced) {
      const f = factorsFor(r);
      if (f) out[r.blueprintId!] = applyYourBpProfit(estimates[r.blueprintId!], f);
    }
    return out;
  }, [estimates, priced, factorsFor]);
}
