/**
 * Keeps logins alive for the hour-long session (EVE access tokens last 20 minutes).
 *
 * A minute before a token expires it is swapped for a new one through /api/eve-refresh. The app keeps the token it
 * first had: this module puts the current one into each request's Authorization header. Changing the token in React
 * state instead would reload lists and reset forms in the middle of whatever the player is doing.
 */

const PRIMARY_KEY = 'forge_token';
const ALTS_KEY    = 'forge_alt_tokens';
const TRADING_KEY = 'forge_trading_token'; // read by the standalone trading window

const LEAD_MS  = 60_000; // refresh at 19 of the 20 minutes
const CHECK_MS = 30_000;

const replaced = new Map<string, string>(); // token → the one that replaced it
const pending  = new Map<string, Promise<void>>();
let rawFetch: typeof fetch;

const latest = (token: string): string => {
  let t = token;
  for (let next = replaced.get(t); next; next = replaced.get(t)) t = next;
  return t;
};

function expiresAt(token: string): number {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return (JSON.parse(atob(part)) as { exp: number }).exp * 1000;
  } catch {
    return Infinity; // not an EVE token: leave it alone
  }
}

function savedAlts(): string[] {
  try { return JSON.parse(sessionStorage.getItem(ALTS_KEY) ?? '[]') as string[]; }
  catch { return []; }
}

const sessionTokens = (): string[] => {
  const primary = sessionStorage.getItem(PRIMARY_KEY);
  return primary ? [primary, ...savedAlts()] : savedAlts();
};

/** Put the new token where a page reload (and the trading window) will find it. */
function store(old: string, next: string): void {
  if (sessionStorage.getItem(PRIMARY_KEY) === old) sessionStorage.setItem(PRIMARY_KEY, next);
  const alts = savedAlts();
  if (alts.includes(old)) sessionStorage.setItem(ALTS_KEY, JSON.stringify(alts.map((t) => (t === old ? next : t))));
  if (localStorage.getItem(TRADING_KEY) === old) localStorage.setItem(TRADING_KEY, next);
}

/** Refresh `token` if it is about to expire. */
function renew(token: string): Promise<void> {
  if (expiresAt(token) - Date.now() > LEAD_MS) return Promise.resolve();
  let p = pending.get(token);
  if (!p) {
    p = (async () => {
      const res = await rawFetch('/api/eve-refresh', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) {
        const { access_token } = await res.json() as { access_token: string };
        if (!sessionTokens().includes(token)) return; // logged out or removed while waiting
        replaced.set(token, access_token);
        store(token, access_token);
      } else if (res.status === 401 && expiresAt(token) <= Date.now() && sessionStorage.getItem(PRIMARY_KEY) === token) {
        window.dispatchEvent(new Event('forge:session-expired'));
      }
    })().catch(() => { /* network fault: the next check tries again */ }).finally(() => pending.delete(token));
    pending.set(token, p);
  }
  return p;
}

/** Tell the server to drop these sessions (logout). */
export function endSessions(): void {
  const tokens = sessionTokens();
  replaced.clear();
  if (tokens.length === 0) return;
  rawFetch?.('/api/eve-logout', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tokens }),
  })?.catch(() => {});
}

/** Call once, before the app renders. */
export function startTokenKeeper(): void {
  rawFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const headers = init?.headers as Record<string, string> | undefined;
    const auth = headers?.Authorization;
    if (!auth?.startsWith('Bearer ')) return rawFetch(input, init);
    const sent = latest(auth.slice(7));
    // Only tokens of this login are renewed. A computer waking from sleep renews here, before the request goes.
    if (sessionTokens().includes(sent)) await renew(sent);
    return rawFetch(input, { ...init, headers: { ...headers, Authorization: `Bearer ${latest(sent)}` } });
  };
  setInterval(() => { sessionTokens().forEach((t) => { void renew(t); }); }, CHECK_MS);
}
