import { useState, useEffect } from 'react';
import type { MaterialBreakdownResponse } from '../types';
import { MAX_RETRIES, postShared, retryable } from './figureRequests';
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
  /** Bumped when your stock and blueprints reach the server. */
  sessionVersion?:  number;
}

const TYPING_MS = 500;

interface Settled { item: number; key: string; data: MaterialBreakdownResponse | null; failed: boolean }

/** One level of the chain beneath a product, for `job.units` of it (default: one run); shared by the chain tree and the hints. */
export function useMaterialBreakdown(typeId: number | null, ctx: ChainContext, job: { units?: number; me?: number } = {}) {
  const { ids, key: buildKey } = useBuildChoices();
  const { regionId, materialRegionId, token, settingsVersion, sessionVersion } = ctx;
  const { me } = job;
  // A typed quantity is asked about once the typing stops; another item is asked about at once.
  const [held, setHeld] = useState({ typeId, units: job.units });
  if (held.typeId !== typeId) setHeld({ typeId, units: job.units });
  const units = held.typeId === typeId ? held.units : job.units;
  useEffect(() => {
    const timer = setTimeout(() => setHeld({ typeId, units: job.units }), TYPING_MS);
    return () => clearTimeout(timer);
  }, [typeId, job.units]);
  const [settled, setSettled] = useState<Settled | null>(null);
  const [retry, setRetry] = useState({ key: '', count: 0 });
  const requestKey = [typeId, regionId, materialRegionId, token, settingsVersion, sessionVersion, units, me, buildKey].join('|');

  useEffect(() => {
    if (typeId === null || !token) return;
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    postShared<MaterialBreakdownResponse>('/api/material-breakdown',
      { typeId, units, me, regionId, materialRegionId, build_ids: [...ids] }, token)
      .then((data) => { if (!cancelled) setSettled({ item: typeId, key: requestKey, data, failed: false }); })
      .catch((e: unknown) => {
        if (cancelled) return;
        setSettled({ item: typeId, key: requestKey, data: null, failed: true });
        const count = retry.key === requestKey ? retry.count : 0;
        if (retryable(e) && count < MAX_RETRIES) retryTimer = setTimeout(() => setRetry({ key: requestKey, count: count + 1 }), 6000);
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
