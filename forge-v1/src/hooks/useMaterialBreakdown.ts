import { useState, useEffect } from 'react';
import type { MaterialBreakdownResponse } from '../types';
import { apiPost } from '../api/client';
import { useBuildChoices } from './useBuildChoices';

// ── Chain drill-down (inline reaction / manufacturing tree) ───────────────────
// The server works the figures out the way True Profit does, so they change with your setup and Buy | Build choices.

/** What the figures depend on besides the item: both hubs, whose login, and the saved manufacturing setup. */
export interface ChainContext {
  regionId:         number;
  materialRegionId: number;
  token:            string | null;
  /** Bumped when Manufacturing Setup is saved. */
  settingsVersion:  number;
}

interface Settled { item: number; key: string; data: MaterialBreakdownResponse | null; failed: boolean }

/** One level of the chain beneath a product, for `job.units` of it (default: one run); shared by the chain tree and the hints. */
export function useMaterialBreakdown(typeId: number | null, ctx: ChainContext, job: { units?: number; me?: number } = {}) {
  const { ids, key: buildKey } = useBuildChoices();
  const { regionId, materialRegionId, token, settingsVersion } = ctx;
  const { units, me } = job;
  const [settled, setSettled] = useState<Settled | null>(null);
  const [retry, setRetry] = useState(0);   // bumps while the hub's prices are still loading
  const requestKey = [typeId, regionId, materialRegionId, token, settingsVersion, units, me, buildKey].join('|');

  useEffect(() => {
    if (typeId === null || !token) return;
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    apiPost<MaterialBreakdownResponse>('/api/material-breakdown',
      { typeId, units, me, regionId, materialRegionId, build_ids: [...ids] }, token)
      .then((data) => { if (!cancelled) setSettled({ item: typeId, key: requestKey, data, failed: false }); })
      .catch(() => {
        if (cancelled) return;
        setSettled({ item: typeId, key: requestKey, data: null, failed: true });
        // most likely the hub's prices are still loading (HTTP 503): try again a few times
        if (retry < 4) retryTimer = setTimeout(() => setRetry((n) => n + 1), 6000);
      });
    return () => { cancelled = true; if (retryTimer) clearTimeout(retryTimer); };
  }, [typeId, token, regionId, materialRegionId, units, me, ids, requestKey, retry]);

  // Figures belong to the item they were fetched for; a refetch of the same item keeps them on screen meanwhile.
  const current = typeId !== null && token && settled?.item === typeId ? settled : null;
  const loading = typeId !== null && !!token && settled?.key !== requestKey;
  const error: 'login' | 'unavailable' | null =
    typeId !== null && !token ? 'login' : !loading && current?.failed ? 'unavailable' : null;
  return { data: current?.data ?? null, loading, error };
}
