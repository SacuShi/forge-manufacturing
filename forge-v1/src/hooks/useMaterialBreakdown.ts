import { useState, useEffect } from 'react';
import type { EsiBlueprint, MaterialBreakdownResponse } from '../types';
import { apiPost } from '../api/client';

// ── Chain drill-down (inline reaction / manufacturing tree) ───────────────────
// Module-level cache keyed by `${typeId}:${regionId}` so re-opening a node (or
// re-expanding after collapse) never refetches. Cleared on full page reload.
const breakdownCache = new Map<string, MaterialBreakdownResponse>();

/** One level of the chain beneath a product (cached per product and hub); shared by the chain tree and the item panel's hints. */
export function useMaterialBreakdown(parentTypeId: number | null, regionId: number, ownedBlueprints: EsiBlueprint[]) {
  const cacheKey = `${parentTypeId}:${regionId}`;
  const [fetchedData, setData] = useState<MaterialBreakdownResponse | null>(null);
  // A cached breakdown is read straight from the cache; the fetched one covers everything else.
  const data = parentTypeId === null ? null : (breakdownCache.get(cacheKey) ?? fetchedData);
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState(false);
  const [retry, setRetry]     = useState(0);   // bumps while the hub's prices are still loading

  useEffect(() => {
    if (parentTypeId === null || breakdownCache.has(cacheKey)) return;
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- guarded request loader: marks loading before the request
    setLoading(true);
    setError(false);
    apiPost<MaterialBreakdownResponse>('/api/material-breakdown', {
      typeId: parentTypeId, regionId, ownedBlueprints,
    })
      .then(res => { if (!cancelled) { breakdownCache.set(cacheKey, res); setData(res); } })
      .catch(() => {
        if (cancelled) return;
        setError(true);
        // most likely the hub's prices are still loading (HTTP 503): try again a few times
        if (retry < 4) retryTimer = setTimeout(() => setRetry(n => n + 1), 6000);
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; if (retryTimer) clearTimeout(retryTimer); };
    // ownedBlueprints reference is stable per render of RightSidebar; key on the IDs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parentTypeId, regionId, retry]);

  return { data, loading, error };
}

