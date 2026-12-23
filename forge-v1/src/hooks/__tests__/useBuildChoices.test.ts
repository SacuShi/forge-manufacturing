// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useBuildChoices, parseChoices, resetBuildChoicesForTest, BUILD_CHOICES_KEY } from '../useBuildChoices';

describe('build choices', () => {
  beforeEach(() => { localStorage.clear(); resetBuildChoicesForTest(); });

  it('starts with everything bought', () => {
    const { result } = renderHook(() => useBuildChoices());
    expect(result.current.ids).toEqual([]);
    expect(result.current.has(20)).toBe(false);
  });

  it('remembers a tick per component, sorted, and survives a reload', () => {
    const { result } = renderHook(() => useBuildChoices());
    act(() => { result.current.set(30, true); result.current.set(20, true); });
    expect(result.current.ids).toEqual([20, 30]);
    expect(result.current.key).toBe('20,30');
    expect(JSON.parse(localStorage.getItem(BUILD_CHOICES_KEY)!)).toEqual([20, 30]);
    resetBuildChoicesForTest();                              // a fresh page load
    expect(renderHook(() => useBuildChoices()).result.current.has(30)).toBe(true);
    act(() => { result.current.set(20, false); });
    expect(result.current.ids).toEqual([30]);
  });

  it('two users of the hook (item panel and a list) see the same ticks at once', () => {
    const a = renderHook(() => useBuildChoices());
    const b = renderHook(() => useBuildChoices());
    act(() => { a.result.current.set(5, true); });
    expect(b.result.current.has(5)).toBe(true);
  });

  it('ignores damaged storage', () => {
    expect(parseChoices('not json')).toEqual([]);
    expect(parseChoices('{"a":1}')).toEqual([]);
    expect(parseChoices('[3,"x",-1,3,2.5,1]')).toEqual([1, 3]);
    expect(parseChoices(null)).toEqual([]);
  });
});
