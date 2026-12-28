/**
 * FORGE v1.2.0 — useTrueCost hook
 *
 * Fetches the True Profit breakdown for the currently selected item.
 *
 * v1.3.0: Accepts separate sellRegionId (where goods are sold) and
 * materialRegionId (where materials are purchased) so the True Profit panel
 * reflects the user's actual sourcing and selling hubs independently.
 *
 * ME and TE are resolved by the caller (App.tsx) via name-based blueprint
 * matching (product type_id → blueprint name → ESI blueprint entry).
 *
 * When the server returns prices_warm=false (cache cold after restart),
 * a silent 15-second retry is scheduled so values auto-upgrade to live prices.
 *
 * Returns: TrueCostResponse (material cost, mfg fees, sales tax, true profit)
 *
 * State model: the effect only talks to the server. What it learns is stored with the item and request it
 * answers (`settled`); `data`, `loading` and `error` are DERIVED from that during render. That is what makes
 * switching items drop the old item's numbers on the very same render, instead of one render later.
 */

import { useState, useEffect } from 'react';
import type { TrueCostResponse } from '../types';
import { apiPost } from '../api/client';

interface UseTrueCostResult {
  data:    TrueCostResponse | null;
  loading: boolean;
  error:   string | null;
}

/** The latest answer: which item it is for, which exact request it answers, and what came back. */
interface Settled {
  item:  number;
  key:   string;
  data:  TrueCostResponse | null;
  error: string | null;
}

// How long to wait before retrying when the server returned estimated (non-live) prices.
// Server kicks off a background price warm on the first cold request; 15s is enough time.
const WARM_RETRY_MS = 15_000;

export const NOT_MANUFACTURABLE_DEFAULT = 'Not manufacturable — this item comes from the LP store, drops, or contracts only.';
const NOT_BUILT_TEXT: Record<string, string> = {
  ore:     'Not manufacturable — refined from ore.',
  moon:    'Not manufacturable — refined from moon ore.',
  ice:     'Not manufacturable — refined from ice.',
  salvage: 'Not manufacturable — salvaged from wrecks.',
  'mined-ore': 'Not manufacturable — ore, mined from asteroids or moons.',
  'mined-ice': 'Not manufacturable — ice, mined from ice fields.',
  gas:      'Not manufacturable — gas, harvested from gas clouds.',
  datacore: 'Not manufacturable — datacores come from research agents, LP stores and exploration sites.',
  pi0:      'Not manufacturable — Planetary Industry raw resource (P0), extracted on planets.',
  pi1:      'Not manufacturable — Planetary Industry item (P1), made on planets from P0.',
  pi2:      'Not manufacturable — Planetary Industry item (P2), made on planets from P1.',
  pi3:      'Not manufacturable — Planetary Industry item (P3), made on planets from P2.',
  pi4:      'Not manufacturable — Planetary Industry item (P4), made on Barren or Temperate planets from P3.',
};

/** Turns a failed request into the text the panel shows. */
function describeError(raw: string): { message: string; notManufacturable: boolean } {
  // If the error body is HTML (Cloudflare 502 / gateway timeout), show a clean message.
  const isHtml = raw.includes('<!DOCTYPE') || raw.includes('<html');
  // 404 "No blueprint found" → nobody builds it. The server adds where raw materials come from instead.
  const notManufacturable = raw.includes('404') && raw.includes('No blueprint found');
  const source = /\(source: ([\w-]+)\)/.exec(raw)?.[1];
  const message = isHtml
    ? 'Server gateway timeout — wait a moment and try again.'
    : notManufacturable
      ? NOT_BUILT_TEXT[source ?? ''] ?? NOT_MANUFACTURABLE_DEFAULT
      : raw;
  return { message, notManufacturable };
}

export function useTrueCost(
  productTypeId:       number | null,
  sellRegionId:        number,        // hub where finished goods are sold
  materialRegionId:    number,        // hub where raw materials are purchased
  me:                  number,        // material efficiency from the character's best blueprint (0 if unknown)
  te:                  number,        // time efficiency — passed through to server for future use
  token:               string | null,
  runs:                number = 1,    // number of manufacturing runs
  implants:            number[] | null = null, // null = the pilot's plugged-in implants; [] = none
  decryptorType:       string | null = null, // v1.35.0 — invention decryptor
  // Bumped by the caller whenever Manufacturing Setup (system/structure/rigs/
  // tax) is saved. The server reads rig_ids etc. fresh from the DB on every
  // call, so this isn't sent to the server — it exists purely to force this
  // effect to re-fire, since a rig-only change touches none of the params
  // above and would otherwise leave the panel showing stale numbers.
  settingsVersion:     number = 0,
  // Components you build (type ids, from useBuildChoices); everything else is bought. Part of the request key.
  buildIds:            readonly number[] = [],
): UseTrueCostResult {
  const [settled, setSettled] = useState<Settled | null>(null);

  const active      = productTypeId !== null && !!token;
  const implantsKey = implants ? implants.join(',') : 'plugged';
  const buildKey    = buildIds.join(',');
  const requestRuns = Math.max(1, runs);
  // Identifies one exact request. Anything that should trigger a refetch is in here.
  const requestKey = [
    productTypeId, sellRegionId, materialRegionId, token, me, te, requestRuns, implantsKey,
    decryptorType, settingsVersion, buildKey,
  ].join('|');

  useEffect(() => {
    if (productTypeId === null || !token) return;
    const item = productTypeId;
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const fetchTrueCost = async (silent: boolean) => {
      try {
        const result = await apiPost<TrueCostResponse>('/api/true-cost', {
          product_id:           item,
          me,
          te,
          runs:                 requestRuns,
          regionId:             sellRegionId,
          materialRegionId:     materialRegionId,
          ...(implantsKey === 'plugged' ? {} : { implants: implantsKey ? implantsKey.split(',').map(Number) : [] }),
          decryptor_type:       decryptorType || 'none',
          build_ids:            buildKey ? buildKey.split(',').map(Number) : [],
        }, token);
        if (cancelled) return;
        setSettled({ item, key: requestKey, data: result, error: null });
        // If the server returned estimated (cached DB) prices, schedule a silent retry so we upgrade to
        // live prices once the warm finishes — also while Jita's prices (needed to price imports) are loading.
        if (!result.prices_warm || result.material_sourcing?.jita_unavailable) {
          retryTimer = setTimeout(() => fetchTrueCost(true), WARM_RETRY_MS);
        }
      } catch (e) {
        if (cancelled || silent) return;
        const { message, notManufacturable } = describeError((e as Error).message);
        // Keep the last numbers for this item visible next to the error, except when it can't be built at all.
        setSettled((prev) => ({
          item, key: requestKey, error: message,
          data: !notManufacturable && prev && prev.item === item ? prev.data : null,
        }));
      }
    };

    void fetchTrueCost(false); // handles its own errors
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [productTypeId, sellRegionId, materialRegionId, token, me, te, requestRuns, implantsKey,
    decryptorType, settingsVersion, buildKey, requestKey]);

  // Numbers belong to the item they were fetched for; another item's must never show under this one. A refetch
  // of the SAME item after a setup change keeps the last numbers visible while it loads.
  const current = active && settled?.item === productTypeId ? settled : null;
  const loading = active && settled?.key !== requestKey;
  return {
    data:  current?.data ?? null,
    loading,
    error: loading ? null : current?.error ?? null,
  };
}
