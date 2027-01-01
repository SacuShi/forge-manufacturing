// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useMaterialBreakdown, type ChainContext } from '../useMaterialBreakdown';
import { resetBuildChoicesForTest, useBuildChoices } from '../useBuildChoices';
import { apiPost } from '../../api/client';

vi.mock('../../api/client', () => ({ apiPost: vi.fn() }));
const post = vi.mocked(apiPost);
const ctx: ChainContext = { regionId: 10000002, materialRegionId: 10000043, token: 't', settingsVersion: 0 };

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

  it('asks nothing without a login, and says why', () => {
    const { result } = renderHook(() => useMaterialBreakdown(5, { ...ctx, token: null }));
    expect(result.current).toMatchObject({ data: null, loading: false, error: 'login' });
    expect(post).not.toHaveBeenCalled();
  });
});
