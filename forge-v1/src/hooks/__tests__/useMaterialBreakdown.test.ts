// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useMaterialBreakdown, type ChainContext } from '../useMaterialBreakdown';
import { resetBuildChoicesForTest, useBuildChoices } from '../useBuildChoices';
import { apiPost } from '../../api/client';

const wait = async () => { for (let i = 0; i < 10; i++) await act(() => vi.advanceTimersByTimeAsync(6000)); };
vi.mock('../../api/client', () => ({ apiPost: vi.fn() }));
const post = vi.mocked(apiPost);
const ctx: ChainContext = { regionId: 10000002, materialRegionId: 10000043, token: 't', settingsVersion: 0 };

afterEach(() => vi.useRealTimers());
beforeEach(() => {
  localStorage.clear();
  resetBuildChoicesForTest();
  post.mockReset();
  post.mockResolvedValue({ typeId: 5, manufacturable: true, materials: [] });
});

describe('useMaterialBreakdown', () => {
  it('asks for the quantity needed, with both hubs, your build choices and login', async () => {
    const { result } = renderHook(() => useMaterialBreakdown(5, ctx, { units: 30, me: 10 }));
    await waitFor(() => expect(result.current.data).not.toBeNull());
    expect(post).toHaveBeenCalledWith('/api/material-breakdown',
      { typeId: 5, units: 30, me: 10, regionId: 10000002, materialRegionId: 10000043, build_ids: [] }, 't');
  });

  it('asks again when your build choices or setup change', async () => {
    const { result, rerender } = renderHook(
      ({ c }) => ({ chain: useMaterialBreakdown(5, c), choices: useBuildChoices() }), { initialProps: { c: ctx } });
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    act(() => result.current.choices.set(7, true));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1]![1]).toMatchObject({ build_ids: [7] });
    rerender({ c: { ...ctx, settingsVersion: 1 } });
    await waitFor(() => expect(post).toHaveBeenCalledTimes(3));
  });

  it('asks once when two places want the same figures', async () => {
    renderHook(() => [useMaterialBreakdown(5, ctx), useMaterialBreakdown(5, ctx)]);
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('asks again once your stock and blueprints reach the server', async () => {
    const { rerender } = renderHook(({ c }) => useMaterialBreakdown(5, c), { initialProps: { c: ctx } });
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    rerender({ c: { ...ctx, sessionVersion: 1 } });
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
  });

  it('waits for the typing to stop before asking about a new quantity', async () => {
    vi.useFakeTimers();
    const { rerender } = renderHook(({ units }) => useMaterialBreakdown(5, ctx, { units }), { initialProps: { units: 1 } });
    for (const units of [10, 100, 1000]) { rerender({ units }); await act(() => vi.advanceTimersByTimeAsync(100)); }
    await act(() => vi.advanceTimersByTimeAsync(700));
    expect(post.mock.calls.map((c) => (c[1] as { units: number }).units)).toEqual([1, 1000]);
  });

  it('retries while prices load, afresh for each new question, and not for a refusal', async () => {
    vi.useFakeTimers();
    post.mockRejectedValue(new Error('API 503 /api/material-breakdown: loading'));
    const { rerender } = renderHook(({ id }) => useMaterialBreakdown(id, ctx), { initialProps: { id: 5 } });
    await wait();
    expect(post).toHaveBeenCalledTimes(5);
    rerender({ id: 6 });
    await wait();
    expect(post).toHaveBeenCalledTimes(10);
    post.mockRejectedValue(new Error('API 429 /api/material-breakdown: slow down'));
    rerender({ id: 7 });
    await wait();
    expect(post).toHaveBeenCalledTimes(11);
  });

  it('asks nothing without a login, and says why', () => {
    const { result } = renderHook(() => useMaterialBreakdown(5, { ...ctx, token: null }));
    expect(result.current).toMatchObject({ data: null, loading: false, error: 'login' });
    expect(post).not.toHaveBeenCalled();
  });
});
