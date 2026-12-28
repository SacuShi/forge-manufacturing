// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAuth } from '../useAuth';

const MIN = 60_000;
const token = `h.${btoa(JSON.stringify({ sub: 'CHARACTER:EVE:1' }))}.s`;

describe('logout timers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    sessionStorage.setItem('forge_token', token); // resume a saved login
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200 })));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const loggedIn = async () => {
    const hook = renderHook(() => useAuth());
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(hook.result.current.status).toBe('authed');
    return hook;
  };
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const touch = () => act(() => { window.dispatchEvent(new Event('mousemove')); });

  it('logs out after 20 minutes without activity', async () => {
    const { result } = await loggedIn();
    await wait(19 * MIN);
    expect(result.current.status).toBe('authed');
    await wait(2 * MIN);
    expect(result.current.status).toBe('idle');
  });

  it('stays in while active, but not past 1 hour', async () => {
    const { result } = await loggedIn();
    for (let i = 0; i < 5; i++) { await wait(10 * MIN); await touch(); }
    await wait(9 * MIN);
    expect(result.current.status).toBe('authed');
    await wait(2 * MIN);
    expect(result.current.status).toBe('idle');
  });
});
