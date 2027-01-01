import { useEffect, useState } from 'react';
import { MAX_RETRIES, postShared, retryable } from './figureRequests';
import { useBuildChoices } from './useBuildChoices';
import { useStockChoices } from './useStockChoices';
import type { ChainContext } from './useMaterialBreakdown';
import type { ShoppingListResponse } from '../types';

// The Components page's shopping list: the quantities typed (remembered in this browser) and what the server says to buy.

const STORE_KEY = 'forge.componentQty.v1';
const DELAY_MS = 600;
const MAX_UNITS = 1_000_000;
const MAX_ITEMS = 500;   // the server's limit

interface Saved { qty: Record<number, number> }

function load(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null') as Partial<Saved> | null;
    const qty = Object.fromEntries(Object.entries(v?.qty ?? {}).filter(([, n]) => Number.isInteger(n) && n > 0));
    return { qty };
  } catch { return { qty: {} }; }
}

interface Settled { key: string; data: ShoppingListResponse | null; failed: boolean }

export function useShoppingList(ctx: ChainContext) {
  const [saved, setSaved] = useState<Saved>(load);
  const [settled, setSettled] = useState<Settled | null>(null);
  const [retry, setRetry] = useState({ key: '', count: 0 });
  const { ids, key: buildKey } = useBuildChoices();
  const stock = useStockChoices();
  const { useStock, buyIds, key: stockKey } = stock;
  const { regionId, materialRegionId, token, settingsVersion, sessionVersion } = ctx;

  useEffect(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(saved)); } catch { /* not saved, still applied this visit */ }
  }, [saved]);

  const items = Object.entries(saved.qty).slice(0, MAX_ITEMS).map(([typeId, units]) => ({ typeId: Number(typeId), units }));
  const itemsKey = JSON.stringify(items);
  const requestKey = [itemsKey, stockKey, regionId, materialRegionId, token, settingsVersion, sessionVersion, buildKey].join('|');

  useEffect(() => {
    if (itemsKey === '[]' || !token) return;
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const timer = setTimeout(() => {
      postShared<ShoppingListResponse>('/api/shopping-list', {
        items: JSON.parse(itemsKey) as unknown, use_stock: useStock, buy_ids: [...buyIds], regionId, materialRegionId, build_ids: [...ids],
      }, token)
        .then((data) => { if (!cancelled) setSettled({ key: requestKey, data, failed: false }); })
        .catch((e: unknown) => {
          if (cancelled) return;
          setSettled({ key: requestKey, data: null, failed: true });
          const count = retry.key === requestKey ? retry.count : 0;
          if (retryable(e) && count < MAX_RETRIES) retryTimer = setTimeout(() => setRetry({ key: requestKey, count: count + 1 }), 6000);
        });
    }, DELAY_MS);
    return () => { cancelled = true; clearTimeout(timer); if (retryTimer) clearTimeout(retryTimer); };
  }, [itemsKey, useStock, buyIds, regionId, materialRegionId, token, ids, requestKey, retry]);

  const setQty = (typeId: number, units: number) => setSaved((s) => {
    const qty = { ...s.qty };
    const n = Math.min(MAX_UNITS, Math.floor(units));
    if (n > 0) qty[typeId] = n; else delete qty[typeId];
    return { ...s, qty };
  });

  const wanted = items.length > 0;
  return {
    qty: saved.qty,
    setQty,
    clear: () => setSaved((s) => ({ ...s, qty: {} })),
    stock,
    // Only the reply to what is asked now: an older list must never be read or copied as this one.
    data: wanted && settled?.key === requestKey ? settled.data : null,
    loading: wanted && !!token && settled?.key !== requestKey,
    error: wanted && !token ? 'login' as const : wanted && settled?.key === requestKey && settled.failed ? 'unavailable' as const : null,
  };
}

export type ShoppingList = ReturnType<typeof useShoppingList>;
