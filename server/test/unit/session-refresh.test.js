import { describe, it, expect, vi, afterEach } from 'vitest';
const { remember, renew, forget, SESSION_MS } = require('../../lib/session-refresh');

const reply = (access, refresh = `${access}-r`) => ({ res: { ok: true, status: 200 }, data: { access_token: access, refresh_token: refresh } });

describe('session refresh', () => {
  afterEach(() => vi.useRealTimers());

  it('renews with the stored refresh token, and the new token renews again', async () => {
    remember({ access_token: 'a1', refresh_token: 'r1' });
    const request = vi.fn().mockResolvedValueOnce(reply('a2', 'r2')).mockResolvedValueOnce(reply('a3'));
    expect(await renew('a1', request)).toBe('a2');
    expect(await renew('a2', request)).toBe('a3');
    expect(request.mock.calls.map((c) => c[0].refresh_token)).toEqual(['r1', 'r2']);
  });

  it('gives the same answer for the same old token without asking EVE twice', async () => {
    remember({ access_token: 'b1', refresh_token: 'r1' });
    const request = vi.fn().mockResolvedValue(reply('b2'));
    expect(await Promise.all([renew('b1', request), renew('b1', request)])).toEqual(['b2', 'b2']);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('ends one hour after login, however often it was renewed', async () => {
    vi.useFakeTimers();
    remember({ access_token: 'c1', refresh_token: 'r1' });
    vi.advanceTimersByTime(SESSION_MS - 1000);
    expect(await renew('c1', async () => reply('c2'))).toBe('c2');
    vi.advanceTimersByTime(2000);
    expect(await renew('c2', async () => reply('c3'))).toBeNull();
  });

  it('knows nothing about an unknown or logged-out token', async () => {
    remember({ access_token: 'd1', refresh_token: 'r1' });
    forget(['d1']);
    const request = vi.fn();
    expect(await renew('d1', request)).toBeNull();
    expect(await renew('nobody', request)).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it('can be retried after EVE was unreachable, but not after EVE refused', async () => {
    remember({ access_token: 'e1', refresh_token: 'r1' });
    await expect(renew('e1', async () => { throw new Error('offline'); })).rejects.toThrow('offline');
    expect(await renew('e1', async () => reply('e2'))).toBe('e2');
    expect(await renew('e2', async () => ({ res: { ok: false, status: 400 }, data: {} }))).toBeNull();
    expect(await renew('e2', async () => reply('e3'))).toBeNull();
  });
});
