// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAuth } from '../useAuth';

const token = `h.${btoa(JSON.stringify({ sub: 'CHARACTER:EVE:1' }))}.s`;
const stack = { item_id: 1, type_id: 34, location_id: 60003760, location_flag: 'Hangar', location_type: 'station', quantity: 5, is_singleton: false };
let assets: unknown[] = [];
let down = false;

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  sessionStorage.setItem('forge_token', token);
  assets = []; down = false;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (down && String(url).includes('/assets/')) return new Response('expired', { status: 403 });
    return new Response(JSON.stringify(String(url).includes('/assets/') ? assets : []), { status: 200 });
  }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('Refresh my data', () => {
  it('re-reads your stock without reloading the page', async () => {
    const { result } = renderHook(() => useAuth());
    await act(() => vi.advanceTimersByTimeAsync(5000));
    assets = [stack];
    let ok = false;
    await act(async () => { ok = await result.current.refreshData(); });
    expect(ok).toBe(true);
    expect(result.current.assets).toEqual([stack]);
    expect(result.current.dataVersion).toBe(1);
    expect(result.current.status).toBe('authed');
  });

  it('keeps what you had when EVE will not answer', async () => {
    assets = [stack];
    const { result } = renderHook(() => useAuth());
    await act(() => vi.advanceTimersByTimeAsync(5000));
    down = true;
    let ok = true;
    await act(async () => {
      const done = result.current.refreshData();
      await vi.advanceTimersByTimeAsync(20000);
      ok = await done;
    });
    expect(ok).toBe(false);
    expect(result.current.assets).toEqual([stack]);
  });
});
