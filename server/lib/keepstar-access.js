'use strict';
// Who may see C-J6MT data: characters the game lets read that structure's market (its own access list).
// A confirmed answer sets a signed cookie, so the requests the site sends without a login are covered too.

const crypto = require('crypto');
const fetch = require('node-fetch');
const security = require('../forge-security');
const { CORP_ENCRYPTION_KEY } = require('./token-crypto');
const { KEEPSTAR_STRUCTURE_ID, KEEPSTAR_REGION_ID } = require('./hubs');

// Kill switch: set false to show C-J6MT to everyone.
const ENABLED = true;
const COOKIE = 'forge_cj';
const DAY_MS = 24 * 60 * 60 * 1000;
const DENIED = 'C-J6MT data is only available to pilots confirmed to have docking access.';

const secret = CORP_ENCRYPTION_KEY
  ? crypto.createHmac('sha256', CORP_ENCRYPTION_KEY).update(COOKIE).digest()
  : crypto.randomBytes(32);
const sign = (text) => crypto.createHmac('sha256', secret).update(text).digest('hex');
const lastConfirmed = new Map(); // characterId → until, for when the game does not answer

/** true / false as the game answers, null when it does not. */
async function probe(token) {
  try {
    const res = await fetch(
      `https://esi.evetech.net/latest/markets/structures/${KEEPSTAR_STRUCTURE_ID}/?datasource=tranquility&page=1`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    await res.text().catch(() => ''); // only the status matters
    return res.ok ? true : res.status === 403 ? false : null;
  } catch {
    return null;
  }
}

function setPass(req, res, characterId) {
  const value = characterId ? `${characterId}.${Date.now() + DAY_MS}` : '';
  res.append('Set-Cookie', `${COOKIE}=${value && `${value}.${sign(value)}`}; Path=/; HttpOnly; SameSite=Lax; `
    + `Max-Age=${value ? DAY_MS / 1000 : 0}${req.secure ? '; Secure' : ''}`);
}

function hasPass(req) {
  const found = String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d+)\\.(\\d+)\\.([0-9a-f]{64})(?:;|$)`));
  if (!found) return false;
  const [, id, until, mac] = found;
  return Number(until) > Date.now() && crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(sign(`${id}.${until}`)));
}

/** Asks the game about a verified character, and gives or withdraws the pass. */
async function checkAccess(req, res) {
  if (!ENABLED) return true;
  const answer = await probe(req.headers.authorization?.replace(/^Bearer\s+/i, ''));
  if (answer === true) lastConfirmed.set(req.characterId, Date.now() + DAY_MS);
  if (answer === false) lastConfirmed.delete(req.characterId);
  const allowed = answer ?? lastConfirmed.get(req.characterId) > Date.now();
  setPass(req, res, allowed ? req.characterId : null);
  return allowed;
}

/** May this request see C-J6MT data? Uses the pass, else checks the login sent with it. */
async function allowed(req, res) {
  if (!ENABLED || hasPass(req)) return true;
  if (!req.headers.authorization) return false;
  return new Promise((resolve) => {
    // verifyEveToken answers the request itself when the token is bad, so it gets a stand-in.
    const refuse = { status: () => ({ json: () => resolve(false) }) };
    security.verifyEveToken(req, refuse, () => resolve(checkAccess(req, res)));
  });
}

const isKeepstar = (value) => value === 'keepstar' || Number(value) === KEEPSTAR_REGION_ID;

/** True when a hub or region field anywhere in the request asks for C-J6MT. */
function asksForKeepstar(value) {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([key, v]) => (/region|hub/i.test(key) && [v].flat().some(isKeepstar)) || asksForKeepstar(v));
}

// The ticker drops its own C-J6MT pins, so one of them does not refuse the whole request.
const OWN_CHECK = new Set(['/api/ticker-prices', '/api/ticker-config']);

/** Refuses any API request naming C-J6MT from someone without access. */
async function keepstarGate(req, res, next) {
  try {
    const named = req.path.split('/').includes(String(KEEPSTAR_REGION_ID)) || asksForKeepstar(req.query) || asksForKeepstar(req.body);
    // The server's own calls are made by the advisor, which checks access itself.
    const internal = req.headers['x-forge-internal'] === security.internalHeaders['x-forge-internal'];
    if (!named || internal || OWN_CHECK.has(req.path) || await allowed(req, res)) return next();
    res.status(403).json({ error: DENIED });
  } catch (err) {
    next(err);
  }
}

module.exports = { keepstarGate, checkAccess, allowed, setPass, isKeepstar, DENIED };
