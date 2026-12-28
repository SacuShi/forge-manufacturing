'use strict';
// Talking to EVE's login service (login.eveonline.com).
//
// CCP answers with a JSON body normally, but with an HTML page when its login service is down, blocking a request or
// rejecting malformed credentials (HTTP 401/5xx). Calling res.json() on that page throws "Unexpected token '<'",
// which reached players as a cryptic message. Every token exchange/refresh goes through requestSsoToken.

const config = require('./config');

/**
 * Parse a login.eveonline.com token reply. Returns the JSON body. If the body isn't JSON, throws an Error with a
 * message a player can act on (the reply's HTTP status is included for the server log).
 */
async function readSsoReply(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch (_) {
    const err = new Error(`EVE's login service sent an unexpected reply (HTTP ${res.status}). Please try again in a minute.`);
    err.ssoStatus = res.status;
    throw err;
  }
}

/**
 * One token request (code exchange or refresh). `fetchImpl` is the caller's fetch; `fields` is the form body.
 * Returns { res, data }; callers check res.ok themselves.
 */
async function requestSsoToken(fetchImpl, fields) {
  const basic = Buffer.from(`${config.eve.clientId}:${config.eve.clientSecret}`).toString('base64');
  const res = await fetchImpl('https://login.eveonline.com/v2/oauth/token', {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${basic}`,
      'Content-Type':  'application/x-www-form-urlencoded',
      'Host':          'login.eveonline.com',
    },
    body: Object.entries(fields).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&'),
  });
  return { res, data: await readSsoReply(res) };
}

module.exports = { readSsoReply, requestSsoToken };
