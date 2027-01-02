// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { useMarketData } from '../useMarketData';
import { apiGet } from '../../api/client';
import { MARKETS } from '../../data/markets';

vi.mock('../../api/client', () => ({ apiGet: vi.fn() }));
const get = vi.mocked(apiGet);
const auth = { token: 't', canDockKeestar: true } as never;
const reply = (name: string) => ({ results: [{ product_name: name }], meta: { hasMore: false } });

afterEach(() => { cleanup(); vi.useRealTimers(); get.mockReset(); });

describe('useMarketData', () => {
  it('ignores a slow reply for a hub you have already left', async () => {
    const pending: Array<(v: unknown) => void> = [];
    get.mockImplementation(() => new Promise((resolve) => { pending.push(resolve); }) as never);
    const { result } = renderHook(() => useMarketData({ auth }));
    act(() => { void result.current.loadMarket(MARKETS[1]!, MARKETS[0]!); });
    act(() => { void result.current.loadMarket(MARKETS[2]!, MARKETS[0]!); });
    await act(async () => { pending[1]!(reply('new')); });
    await act(async () => { pending[0]!(reply('old')); });
    expect(result.current.rawResults).toEqual(reply('new').results);
  });

  it('ignores a slow reply to an earlier search', async () => {
    vi.useFakeTimers();
    const pending: Array<(v: unknown) => void> = [];
    get.mockImplementation(() => new Promise((resolve) => { pending.push(resolve); }) as never);
    const { result } = renderHook(() => useMarketData({ auth }));
    act(() => { result.current.handleMarketSearch('ab'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    act(() => { result.current.handleMarketSearch('abc'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    await act(async () => { pending[1]!(reply('new')); });
    await act(async () => { pending[0]!(reply('old')); });
    expect(result.current.marketSearchResults).toEqual(reply('new').results);
  });
});
