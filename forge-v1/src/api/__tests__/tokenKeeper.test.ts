// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { startTokenKeeper, endSessions } from '../tokenKeeper';

const jwt = (name: string, secondsLeft: number) =>
  `h.${btoa(JSON.stringify({ name, exp: Math.floor(Date.now() / 1000) + secondsLeft }))}.s`;

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const bearer = (t: string) => ({ headers: { Authorization: `Bearer ${t}` } });

describe('tokenKeeper', () => {
  const realFetch = window.fetch;
  const server = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    localStorage.clear();
    server.mockReset();
    window.fetch = server;
    startTokenKeeper();
  });
  afterEach(() => {
    endSessions();
    vi.useRealTimers();
    window.fetch = realFetch;
  });

  it('leaves a token alone for its first 19 minutes, then swaps it everywhere', async () => {
    const old = jwt('old', 20 * 60);
    const next = jwt('next', 40 * 60);
    sessionStorage.setItem('forge_token', old);
    localStorage.setItem('forge_trading_token', old);
    server.mockImplementation(async (url) => reply(url === '/api/eve-refresh' ? { access_token: next } : {}));

    await vi.advanceTimersByTimeAsync(18.5 * 60_000);
    expect(server).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('forge_token')).toBe(next);
    expect(localStorage.getItem('forge_trading_token')).toBe(next);

    await window.fetch('/api/thing', bearer(old)); // the app still holds the first token
    expect(server.mock.calls[1][1]?.headers).toEqual({ Authorization: `Bearer ${next}` });
  });

  it('renews an expired alt token before the request goes (computer woke up)', async () => {
    const old = jwt('alt', -30);
    const next = jwt('alt2', 20 * 60);
    sessionStorage.setItem('forge_alt_tokens', JSON.stringify([old]));
    server.mockImplementation(async (url) => reply(url === '/api/eve-refresh' ? { access_token: next } : {}));

    await window.fetch('/api/thing', bearer(old));
    expect(server.mock.calls.map((c) => c[0])).toEqual(['/api/eve-refresh', '/api/thing']);
    expect(server.mock.calls[1][1]?.headers).toEqual({ Authorization: `Bearer ${next}` });
    expect(JSON.parse(sessionStorage.getItem('forge_alt_tokens')!)).toEqual([next]);
  });

  it('ends the session when the main token has expired and cannot be renewed', async () => {
    sessionStorage.setItem('forge_token', jwt('gone', -30));
    server.mockResolvedValue(reply({}, 401));
    const expired = vi.fn();
    window.addEventListener('forge:session-expired', expired);
    await vi.advanceTimersByTimeAsync(30_000);
    window.removeEventListener('forge:session-expired', expired);
    expect(expired).toHaveBeenCalled();
  });
});
