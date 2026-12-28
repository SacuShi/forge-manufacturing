// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act, cleanup } from '@testing-library/react';

const apiPost = vi.fn();
vi.mock('../../api/client', () => ({ apiPost: (...a: unknown[]) => apiPost(...a) }));

import { useYourFigures } from '../useYourFigures';
import { setPanelChoices, resetPanelChoicesForTest } from '../usePanelChoices';
import type { MarketItem } from '../../types';

const rows = [
  { listBlueprintId: 1, profitPerRun: 999, margin: 50, iskPerHour: 1 },
  { blueprintId: 2, listBlueprintId: 2, bpMe: 10, bpTe: 20, profitPerRun: 999, margin: 50, iskPerHour: 1 },
] as unknown as MarketItem[];

beforeEach(() => {
  resetPanelChoicesForTest();
  apiPost.mockReset();
  apiPost.mockResolvedValue({ prices_warm: true, results: [
    { blueprint_id: 1, figures: { profit: 100, margin: 10, isk_per_hour: 200, total_seconds: 3600 } },
    { blueprint_id: 2, figures: null },
  ] });
});
afterEach(cleanup);

describe('useYourFigures', () => {
  it('shows the panel figures on every row, and claims none where a price is missing', async () => {
    const { result } = renderHook(() => useYourFigures(rows, 't', 1, 2, 0));
    expect(result.current[0].figureState).toBe('pending');
    await waitFor(() => expect(result.current[0].figureState).toBe('net'));
    expect(result.current[0]).toMatchObject({ profitPerRun: 100, margin: 10, iskPerHour: 200, buildTimeMinutes: 60 });
    expect(result.current[1].figureState).toBe('unpriced');
    expect(apiPost.mock.calls[0][1]).not.toHaveProperty('implants');
  });

  it('keeps the list estimate when signed out', () => {
    const { result } = renderHook(() => useYourFigures(rows, null, 1, 2, 0));
    expect(result.current[0]).toMatchObject({ profitPerRun: 999, figureState: undefined });
    expect(apiPost).not.toHaveBeenCalled();
  });

  it('asks again with the implants, decryptor and pilot picked on the panel', async () => {
    renderHook(() => useYourFigures(rows, 't', 1, 2, 0));
    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(1));
    act(() => setPanelChoices({ implants: [27171], decryptor: 'attainment', token: 'alt' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(2));
    expect(apiPost.mock.calls[1][1]).toMatchObject({ implants: [27171], decryptor_type: 'attainment' });
    expect(apiPost.mock.calls[1][2]).toBe('alt');
  });
});
