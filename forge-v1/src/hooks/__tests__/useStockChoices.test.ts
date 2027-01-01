// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useStockChoices, resetStockChoicesForTest, applyStockChoices } from '../useStockChoices';
import type { ItemDetailApiResponse } from '../../types';

beforeEach(() => { localStorage.clear(); resetStockChoicesForTest(); });

describe('stock choices', () => {
  it('uses your stock by default', () => {
    const { result } = renderHook(() => useStockChoices());
    expect(result.current.useStock).toBe(true);
    expect(result.current.uses(34)).toBe(true);
  });

  it('carries over the old Components tickbox', () => {
    localStorage.setItem('forge.componentQty.v1', JSON.stringify({ qty: {}, useStock: false }));
    const { result } = renderHook(() => useStockChoices());
    expect(result.current.useStock).toBe(false);
  });

  it('is shared: one material set to buy is seen everywhere and remembered', () => {
    const a = renderHook(() => useStockChoices()), b = renderHook(() => useStockChoices());
    act(() => a.result.current.setBuy(34, true));
    expect(b.result.current.uses(34)).toBe(false);
    expect(b.result.current.uses(35)).toBe(true);
    resetStockChoicesForTest();
    expect(renderHook(() => useStockChoices()).result.current.buyIds).toEqual([34]);
  });

  it('counts none of what you would rather buy', () => {
    const detail = { buildInfo: { materials: [{ materialId: 34, have: 10 }, { materialId: 35, have: 5 }] } } as unknown as ItemDetailApiResponse;
    const out = applyStockChoices(detail, (id) => id !== 34);
    expect(out?.buildInfo?.materials.map((m) => m.have)).toEqual([0, 5]);
    expect(applyStockChoices(null, () => true)).toBeNull();
  });
});
