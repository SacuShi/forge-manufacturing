'use strict';
// Keeps a login alive for an hour. EVE access tokens last 20 minutes, so the server holds each login's refresh token,
// in memory only, and swaps it for a new access token when the browser asks. The browser never sees the refresh token.
//
// An entry is found by the hash of the access token it was issued with: only the holder of that exact token can renew
// it. Asking again with the same token returns the same answer (two tabs, or a reload mid-request). A server restart
// forgets everything, and players are logged out when their current token expires.

const crypto = require('crypto');

const SESSION_MS = 60 * 60 * 1000;

const sessions = new Map();
const keyOf = (accessToken) => crypto.createHash('sha256').update(String(accessToken)).digest('hex');

function prune(now) {
  for (const [key, s] of sessions) if (s.until <= now) sessions.delete(key);
}

/** Start (or carry on) the hour for one token reply from EVE. */
function remember(tokenData, until = Date.now() + SESSION_MS) {
  if (!tokenData.access_token || !tokenData.refresh_token) return;
  prune(Date.now());
  sessions.set(keyOf(tokenData.access_token), { refreshToken: tokenData.refresh_token, until, next: null });
}

/**
 * The new access token for `accessToken`, or null when there is no session for it (unknown, over an hour old, or EVE
 * refused the refresh token). `requestToken(fields)` resolves to { res, data }. Throws when EVE cannot be reached.
 */
async function renew(accessToken, requestToken) {
  prune(Date.now());
  const key = keyOf(accessToken);
  const s = sessions.get(key);
  if (!s) return null;
  if (!s.next) {
    s.next = (async () => {
      const { res, data } = await requestToken({ grant_type: 'refresh_token', refresh_token: s.refreshToken });
      if (!res.ok) {
        if (res.status >= 500) throw new Error(`EVE's login service is unavailable (HTTP ${res.status})`);
        sessions.delete(key);
        return null;
      }
      // Logged out while EVE was answering: keep it that way.
      if (!sessions.has(key)) return null;
      remember({ access_token: data.access_token, refresh_token: data.refresh_token || s.refreshToken }, s.until);
      return data.access_token;
    })();
    s.next.catch(() => { s.next = null; }); // a network or EVE fault can be retried
  }
  return s.next;
}

/** Logout: drop the sessions for these access tokens. */
function forget(accessTokens) {
  for (const t of accessTokens) sessions.delete(keyOf(t));
}

module.exports = { remember, renew, forget, SESSION_MS };
