/**
 * The lists show the item panel's own figures: one run of each row, calculated by the server with your blueprint,
 * skills, structure, rigs, implants, decryptor, fees, tax and freight (/api/make-or-buy). Until a row's figures
 * arrive it is 'pending'; 'unpriced' means a price is missing, so no figure is claimed.
 */

import { useEffect, useMemo, useState } from 'react';
import { apiPost } from '../api/client';
import { useBuildChoices } from './useBuildChoices';
import { usePanelChoices, choiceFields, choiceKey } from './usePanelChoices';
import { formatBuildTime } from '../utils/format';
import type { BlueprintProfit, MarketItem } from '../types';

const BATCH = 50;          // the server's limit
const RETRY_MS = 5000;     // hub prices still loading
const MAX_TRIES = 5;

export interface RowFigures { profit: number; margin: number; isk_per_hour: number; total_seconds: number }
interface Result { blueprint_id: number | null; figures?: RowFigures | null; yours?: { built?: { name: string }[] } | null }
interface Response { prices_warm: boolean; results: Result[] }
interface Answer { figures: RowFigures | null; built?: string[] }

export interface BpRow { blueprintId?: number; listBlueprintId?: number; bpMe?: number; bpTe?: number }

/** The blueprint to calculate with: the one you own, else the list's own (ME 0 / TE 0). */
const idOf = (i: BpRow) => i.blueprintId ?? i.listBlueprintId;

const keyOf = (scope: string, i: BpRow) => `${scope}|${idOf(i)}|${i.bpMe ?? 0}|${i.bpTe ?? 0}`;

/** Looks up each row's answer; undefined until loaded. */
function useRowAnswers(
  items: readonly BpRow[], pageToken: string | null, regionId: number, materialRegionId: number, settingsVersion: number,
): ((row: BpRow) => Answer | undefined) & { signedIn: boolean } {
  const build = useBuildChoices();
  const panel = usePanelChoices();
  const token = panel.token ?? pageToken;
  const scope = `${regionId}.${materialRegionId}.${settingsVersion}.${build.key}.${choiceKey(panel)}.${token?.slice(-16) ?? ''}`;
  const [answers, setAnswers] = useState<ReadonlyMap<string, Answer>>(new Map());
  const [attempt, setAttempt] = useState({ scope: '', n: 0 });
  const tries = attempt.scope === scope ? attempt.n : 0;

  // The next batch still to be fetched; answered rows drop out, so this walks through the whole list.
  const wanted = useMemo(
    () => items.filter((i) => idOf(i) && !answers.has(keyOf(scope, i))).slice(0, BATCH),
    [items, answers, scope],
  );

  useEffect(() => {
    if (!token || wanted.length === 0 || tries >= MAX_TRIES) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const retry = () => { timer = setTimeout(() => setAttempt({ scope, n: tries + 1 }), RETRY_MS); };
    apiPost<Response>('/api/make-or-buy', {
      items: wanted.map((i) => ({ blueprint_id: idOf(i), me: i.bpMe ?? 0, te: i.bpTe ?? 0 })), regionId, materialRegionId,
      build_ids: build.ids, ...choiceFields(panel),
    }, token)
      .then((res) => {
        if (cancelled) return;
        if (!res.prices_warm) { retry(); return; }
        setAnswers((prev) => {
          const next = new Map(prev);
          for (const i of wanted) {
            const r = res.results.find((x) => x.blueprint_id === idOf(i));
            next.set(keyOf(scope, i), { figures: r?.figures ?? null, built: r?.yours?.built?.map((b) => b.name) });
          }
          return next;
        });
      })
      .catch(() => { if (!cancelled) retry(); });
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [wanted, tries, token, scope, regionId, materialRegionId, build.ids, panel]);

  return useMemo(() => Object.assign((row: BpRow) => answers.get(keyOf(scope, row)), { signedIn: !!token }), [answers, scope, token]);
}

/** Signed out there is nothing to calculate with: no state, so the list's own estimate shows (and the page says so). */
const stateOf = (a: Answer | undefined, signedIn: boolean) => (!signedIn ? undefined : !a ? 'pending' : a.figures ? 'net' : 'unpriced');
const builtOf = (a: Answer | undefined) => (a?.built?.length ? a.built : undefined);

export function useYourFigures(
  items: MarketItem[], token: string | null, regionId: number, materialRegionId: number, settingsVersion: number,
): MarketItem[] {
  const answerFor = useRowAnswers(items, token, regionId, materialRegionId, settingsVersion);
  return useMemo(() => items.map((i) => {
    const a = answerFor(i);
    const f = a?.figures;
    const row: MarketItem = { ...i, figureState: stateOf(a, answerFor.signedIn), yourFigures: !!i.blueprintId, builtComponents: builtOf(a) };
    return f ? {
      ...row, profitPerRun: f.profit, margin: f.margin, iskPerHour: f.isk_per_hour,
      buildTime: formatBuildTime(f.total_seconds), buildTimeMinutes: Math.round(f.total_seconds / 60),
    } : row;
  }), [items, answerFor]);
}

/** The same for a blueprint list: `rows` is the copy of each blueprint to calculate with (keep it memoised). */
export function useYourBpProfits(
  estimates: Record<number, BlueprintProfit>, rows: readonly BpRow[],
  token: string | null, regionId: number, materialRegionId: number, settingsVersion: number,
): Record<number, BlueprintProfit> {
  // Only blueprints with an estimate are on the market at all.
  const priced = useMemo(() => rows.filter((r) => r.blueprintId && estimates[r.blueprintId]), [rows, estimates]);
  const answerFor = useRowAnswers(priced, token, regionId, materialRegionId, settingsVersion);
  return useMemo(() => {
    const out = { ...estimates };
    for (const r of priced) {
      const a = answerFor(r);
      const f = a?.figures;
      out[r.blueprintId!] = {
        ...estimates[r.blueprintId!], figureState: stateOf(a, answerFor.signedIn), builtComponents: builtOf(a),
        ...(f ? { profit: f.profit, margin: f.margin, iskPerHour: f.isk_per_hour, buildTime: f.total_seconds } : {}),
      };
    }
    return out;
  }, [estimates, priced, answerFor]);
}
