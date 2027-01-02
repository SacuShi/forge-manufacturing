/**
 * FORGE Security Middleware — v1.5.5
 *
 * Rate limits, token verification (with JWKS), and input validation.
 *
 * HOW EVE AUTHENTICATION WORKS (for readers unfamiliar with EVE SSO)
 * ────────────────────────────────────────────────────────────────────
 * EVE uses standard OAuth2 (the same protocol as "Login with Google"). When the
 * user authenticates, CCP issues a JWT (JSON Web Token) — a short cryptographically
 * signed string that encodes the user's character ID. FORGE verifies this signature
 * against CCP's public key (fetched from the JWKS endpoint) before trusting any
 * claim in the token. This is called RS256 verification.
 *
 * Why verify the signature? A JWT without signature verification is just a
 * base64-encoded JSON blob — anyone could forge one. The signature ensures
 * only CCP could have issued it.
 *
 * Rate-limit budget (per IP window):
 *   apiLimiter   — 300 req / 5 min   (generous for multi-char combined re-POSTs)
 *   authLimiter  — 20  req / 15 min  (EVE SSO callbacks)
 *   adminLimiter — 10  req / 15 min  (admin key endpoints — brute-force protection)
 *   aiLimiter    — 30  req / 10 min  (AI chat completions)
 *
 * Note on rate-limit storage: the limiters use express-rate-limit's default
 * in-memory store, which resets on server restart. Acceptable for a personal
 * tool; a Redis store would be needed for a multi-process/multi-server deployment.
 *
 * Note on unauthenticated PI planner routes: /api/pi-planner/regions, /targets,
 * and /plan use only apiLimiter and no verifyEveToken. This is deliberate — they
 * return no user-specific data (only SDE geography and chain topology), so there
 * is no sensitive data to protect. apiLimiter prevents resource abuse.
 */

'use strict';

const logger = require('./lib/logger');
const rateLimit = require('express-rate-limit');
const crypto = require('crypto');
const config = require('./lib/config');

// The AI tools call this server's own routes. This per-process secret keeps those calls
// out of the per-IP budget, which every user would otherwise share through localhost.
// (Never trust the loopback address itself: all Cloudflare tunnel traffic arrives on it.)
const INTERNAL_KEY = crypto.randomBytes(24).toString('hex');
const internalHeaders = { 'x-forge-internal': INTERNAL_KEY };

// ── Rate limiters ─────────────────────────────────────────────────────────────

/** General API calls (market, session-data, blueprints, assets, etc.) */
const apiLimiter = rateLimit({
  windowMs:        5 * 60 * 1000,
  max:             300,
  skip:            (req) => req.headers['x-forge-internal'] === INTERNAL_KEY,
  standardHeaders: true,
  legacyHeaders:   false,
  message:         { error: 'Too many requests, please try again later' },
});

/** EVE SSO token exchange and auth callbacks */
const authLimiter = rateLimit({
  windowMs:        15 * 60 * 1000,
  max:             20,
  standardHeaders: true,
  legacyHeaders:   false,
  message:         { error: 'Too many authentication attempts, please try again later' },
});

/** Admin key endpoints — tight to prevent brute-force of FORGE_ADMIN_KEY */
const adminLimiter = rateLimit({
  windowMs:        15 * 60 * 1000,
  max:             10,
  standardHeaders: true,
  legacyHeaders:   false,
  message:         { error: 'Too many admin requests, please try again later' },
});

/** AI chat completions */
const aiLimiter = rateLimit({
  windowMs:        10 * 60 * 1000,
  max:             30,
  standardHeaders: true,
  legacyHeaders:   false,
  message:         { error: 'AI rate limit reached, please wait a moment' },
});

// ── EVE JWKS Verification ─────────────────────────────────────────────────────
//
// EVE SSO issues RS256-signed JWTs.  We verify the signature against CCP's public
// JWKS before trusting any claim in the token.  The JWKS is cached for 1 hour and
// auto-refreshed if a key is not found (handles key rotation).

const EVE_JWKS_URI = 'https://login.eveonline.com/oauth/jwks';
const JWKS_TTL_MS  = 60 * 60 * 1000; // 1 hour

// All JWKS state in one object — prevents the three vars from drifting out of sync
const _jwks = { data: null, fetchedAt: 0, inFlight: null };

async function fetchJwks(force = false) {
  if (!force && _jwks.data && (Date.now() - _jwks.fetchedAt) < JWKS_TTL_MS) {
    return _jwks.data;
  }
  // Deduplicate concurrent fetches — thundering-herd guard on cold start
  if (!force && _jwks.inFlight) return _jwks.inFlight;

  _jwks.inFlight = (async () => {
    const controller = new AbortController();
    const timeout    = setTimeout(() => controller.abort(), 5000); // 5s hard deadline
    try {
      const res = await fetch(EVE_JWKS_URI, {
        signal:  controller.signal,
        headers: { 'User-Agent': 'FORGE Manufacturing Intelligence / forge-ukc.com' },
      });
      if (!res.ok) throw new Error(`JWKS fetch failed: ${res.status}`);
      _jwks.data      = await res.json();
      _jwks.fetchedAt = Date.now();
      return _jwks.data;
    } finally {
      clearTimeout(timeout);
      _jwks.inFlight = null;
    }
  })();

  return _jwks.inFlight;
}

/**
 * Verify an EVE SSO JWT and return its decoded payload.
 * Throws if the signature is invalid, the token is expired, or JWKS is unavailable.
 */
async function verifyEveJwt(token) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed JWT');

  let header, payload;
  try {
    header  = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    throw new Error('Invalid JWT encoding');
  }

  // Check expiry first — fast rejection before any network call
  const now = Math.floor(Date.now() / 1000);
  if (payload.exp && payload.exp < now) throw new Error('Token expired');

  // Find matching JWK; retry once with a forced refresh to handle key rotation
  let jwk;
  for (const force of [false, true]) {
    const jwks = await fetchJwks(force);
    jwk = jwks?.keys?.find(k => !header.kid || k.kid === header.kid); // a malformed JWKS body counts as "no match"
    if (jwk) break;
  }
  if (!jwk) throw new Error(`No matching JWK for kid: ${header.kid}`);

  // Verify RS256 signature using Node 18+ Web Crypto API
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Web Crypto unavailable — requires Node 18+');

  const publicKey = await subtle.importKey(
    'jwk', jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false, ['verify']
  );

  const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`);
  const signature    = Buffer.from(parts[2], 'base64url');
  const valid        = await subtle.verify('RSASSA-PKCS1-v1_5', publicKey, signature, signingInput);
  if (!valid) throw new Error('JWT signature verification failed');

  return payload;
}

/**
 * Decode JWT payload without signature verification.
 * Used ONLY as a fallback when JWKS is temporarily unreachable.
 */
function _decodeJwtUnsafe(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

// ── Shared token extraction ───────────────────────────────────────────────────

/**
 * Extract and verify the EVE character from an Authorization header.
 * Pure function — does not touch req/res, so it can be called from any middleware.
 * Returns { characterId, characterName, payload } or throws with a `.status` property.
 *
 * Falls back to unsigned decode if JWKS is temporarily unreachable (logs a warning).
 * Hard-rejects on any other failure (bad signature, expired, wrong Node version).
 */
async function extractCharacterFromToken(authHeader) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw Object.assign(new Error('Missing or invalid Authorization header'), { status: 401 });
  }

  const token = authHeader.slice(7);
  let payload;

  try {
    payload = await verifyEveJwt(token);
  } catch (verifyErr) {
    // Only genuine network/timeout failures trigger the decode-only fallback.
    // HTTP errors from CCP (403 rate-limit, 500 outage) are NOT network failures —
    // they must hard-reject, or a CCP-side rate-limit becomes an auth bypass window.
    // Local errors (bad signature, expired token, wrong Node version) also hard-reject.
    const isNetworkFailure =
      verifyErr.code === 'ECONNRESET' ||
      verifyErr.code === 'ECONNREFUSED' ||
      verifyErr.code === 'ETIMEDOUT' ||
      verifyErr.name === 'AbortError' ||
      verifyErr.message === 'fetch failed';  // generic Node fetch network error
    if (isNetworkFailure) {
      logger.warn('⚠ JWKS network failure — using decode-only fallback:', verifyErr.message);
      payload = _decodeJwtUnsafe(token);
    } else {
      throw Object.assign(new Error('Invalid or expired token'), { status: 401 });
    }
  }

  if (!payload?.sub) {
    throw Object.assign(new Error('Invalid token payload'), { status: 401 });
  }

  // EVE JWT sub: "CHARACTER:EVE:<characterId>"
  const subParts    = String(payload.sub).split(':');
  const characterId = subParts.length === 3 ? parseInt(subParts[2], 10) : null;
  if (!characterId || isNaN(characterId)) {
    throw Object.assign(new Error('Cannot extract character ID from token'), { status: 401 });
  }

  return { characterId, characterName: payload.name || '', payload };
}

// ── EVE SSO token verification ────────────────────────────────────────────────

/**
 * Express middleware: verifies the Bearer token from EVE SSO.
 *
 * On success sets:
 *   req.characterId    — numeric EVE character ID (flat for route handler compat)
 *   req.eveCharacter   — { characterId, characterName }
 *   req._evePayload    — full JWT payload (cached so verifyCharacterOwnership
 *                        can skip re-verification on the same request)
 */
async function verifyEveToken(req, res, next) {
  try {
    const { characterId, characterName, payload } =
      await extractCharacterFromToken(req.headers.authorization);

    req.characterId  = characterId;
    req.eveCharacter = { characterId, characterName };
    req._evePayload  = payload; // short-circuit verifyCharacterOwnership on same request
    next();
  } catch (err) {
    res.status(err.status || 401).json({ error: err.message });
  }
}

/**
 * Express middleware: verifies EVE token AND checks that the characterId in the
 * route param (:characterId) matches the token's character.
 *
 * Short-circuits RS256 verification when verifyEveToken already ran (req._evePayload set),
 * avoiding a second importKey + verify per request on ownership-checked routes.
 */
async function verifyCharacterOwnership(req, res, next) {
  try {
    // Reuse the already-verified identity from verifyEveToken if present
    if (!req.characterId) {
      const { characterId, characterName, payload } =
        await extractCharacterFromToken(req.headers.authorization);
      req.characterId  = characterId;
      req.eveCharacter = { characterId, characterName };
      req._evePayload  = payload;
    }

    const routeCharId = parseInt(req.params.characterId, 10);
    if (req.characterId !== routeCharId) {
      return res.status(403).json({ error: 'Token does not match requested character' });
    }
    next();
  } catch (err) {
    res.status(err.status || 401).json({ error: err.message });
  }
}

// ── Input validation middleware ───────────────────────────────────────────────

/**
 * Express middleware: validates the AI chat request body.
 * Expects { messages: Array<{ role: 'user'|'assistant', content: string }> }
 * Matches the shape sent by the frontend and read by /api/ai-chat handler.
 */
function validateAiChatInput(req, res, next) {
  const body = req.body;
  if (!body || typeof body !== 'object') {
    return res.status(400).json({ error: 'Request body must be a JSON object' });
  }

  const { messages } = body;
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages must be a non-empty array' });
  }
  if (messages.length > 60) {
    return res.status(400).json({ error: 'messages exceeds 60 entry limit' });
  }
  for (const msg of messages) {
    if (!msg || typeof msg !== 'object') {
      return res.status(400).json({ error: 'each message must be an object' });
    }
    if (msg.role !== 'user' && msg.role !== 'assistant') {
      return res.status(400).json({ error: 'message role must be "user" or "assistant"' });
    }
    if (typeof msg.content !== 'string' || msg.content.trim().length === 0) {
      return res.status(400).json({ error: 'message content must be a non-empty string' });
    }
    if (msg.content.length > 8000) {
      return res.status(400).json({ error: 'message content exceeds 8000 character limit' });
    }
  }
  next();
}

/**
 * Express middleware: validates a chat message save body.
 * Expects { role: 'user'|'assistant', content: string, conversationId?: string }
 * Matches the shape sent by the frontend and read by /api/save-message handler.
 */
function validateChatMessage(req, res, next) {
  const { role, content } = req.body || {};
  if (role !== 'user' && role !== 'assistant') {
    return res.status(400).json({ error: 'role must be "user" or "assistant"' });
  }
  if (typeof content !== 'string' || content.trim().length === 0) {
    return res.status(400).json({ error: 'content must be a non-empty string' });
  }
  if (content.length > 8000) {
    return res.status(400).json({ error: 'content exceeds 8000 character limit' });
  }
  next();
}

// ── Error handler ─────────────────────────────────────────────────────────────

/**
 * Express 4-argument error-handling middleware.
 * Registered last (after all routes) via app.use(security.errorHandler).
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // Client disconnected mid-request (closed tab, navigated away, network drop).
  // Not a server bug — log nothing, nothing to send back.
  if (err.code === 'ECONNABORTED' || err.type === 'request.aborted') return;

  logger.error('Unhandled server error:', err);
  const status = typeof err.status === 'number' ? err.status :
                 typeof err.statusCode === 'number' ? err.statusCode : 500;
  const message = (err.message || 'Internal server error')
    .replace(/\/[^\s"']+\.(db|js|json|sqlite)/gi, '[file]')
    .replace(/\/home\/[^\s"']+/gi, '[path]');
  res.status(status).json({ error: message });
}

// ── Exports ───────────────────────────────────────────────────────────────────

/** True when `provided` is FORGE_ADMIN_KEY (timing-safe). */
function isAdminKey(provided) {
  const adminKey = config.adminKey;
  if (!adminKey || !provided) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(adminKey);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Route guard for admin endpoints: the X-Admin-Key header must match. */
function requireAdmin(req, res, next) {
  if (!isAdminKey(req.headers['x-admin-key'])) return res.status(403).json({ error: 'Unauthorized' });
  next();
}

module.exports = {
  isAdminKey,
  requireAdmin,
  internalHeaders,
  apiLimiter,
  authLimiter,
  adminLimiter,
  aiLimiter,
  verifyEveToken,
  extractCharacterFromToken,
  verifyCharacterOwnership,
  validateAiChatInput,
  validateChatMessage,
  errorHandler,
};
