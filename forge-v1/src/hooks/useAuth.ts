/**
 * FORGE v1.5 — useAuth hook
 *
 * Manages the complete EVE Online OAuth2 authentication lifecycle:
 *
 *   1. On mount: check sessionStorage for a previously saved token.
 *      If found, resume the session without re-authenticating.
 *      Also restores any alt characters saved in forge_alt_tokens.
 *
 *   2. OAuth callback: if the URL contains ?code=xxx, exchange it for an
 *      access token via POST /api/eve-token, then load character data.
 *      If forge_adding_alt is set in sessionStorage, the callback loads
 *      the character as an alt rather than replacing the primary.
 *
 *   3. Login: redirect the browser to the EVE SSO URL with the correct
 *      scopes. A CSRF state token is stored in sessionStorage and verified
 *      on callback.
 *
 *   4. Data loading: after a successful token exchange, load assets,
 *      blueprints, wallet, and jobs from ESI, then cache the session on
 *      the FORGE server (required for AI chat to work).
 *
 *   5. Logout: clear the token and all character data from state and storage.
 *
 * v1.5 additions:
 *   - altCharacters: AltCharacter[] — additional logged-in characters
 *   - addCharacter()  — triggers EVE SSO flow for an additional character
 *   - removeCharacter(characterId) — removes an alt from state + sessionStorage
 *   - forge_alt_tokens sessionStorage key stores alt tokens as JSON array
 *   - forge_adding_alt flag distinguishes alt login from primary login
 *
 * Security note (sessionStorage):
 *   All EVE Bearer tokens live in sessionStorage (cleared on tab close).
 *   The blast radius of an XSS attack is all loaded characters simultaneously.
 *   Mitigation: deploy with a strict Content-Security-Policy header on the
 *   server to block injected scripts.  A future improvement is to proxy ESI
 *   calls through the FORGE server with HttpOnly session cookies so raw tokens
 *   never reach the browser's JS environment.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import type {
  CharacterInfo,
  ActiveJob,
  EsiBlueprint,
  EsiAsset,
  EsiJob,
  EsiCharacter,
  AltCharacter,
  JumpClone,
  RememberedCharacter,
} from '../types';
import { esiFetchAll, esiGet, esiErrorStatus, apiGet, apiPost } from '../api/client';
import { endSessions } from '../api/tokenKeeper';
import { splitAssetSafety, isInAssetSafety } from '../utils/assetSafety';
import { SLOT_HOLDING_STATUSES, jobTimeRemaining } from '../utils/jobs';

// ── EVE OAuth constants (must match EVE Developer Portal registration) ────────

const EVE_CLIENT_ID = import.meta.env.VITE_EVE_CLIENT_ID as string;
const SCOPES =
  'esi-assets.read_assets.v1 esi-characters.read_blueprints.v1 ' +
  'esi-wallet.read_character_wallet.v1 esi-industry.read_character_jobs.v1 ' +
  'esi-skills.read_skills.v1 ' +
  'esi-planets.manage_planets.v1 ' +
  'esi-characters.read_standings.v1 ' +
  'esi-characters.read_corporation_roles.v1 ' +
  'esi-corporations.read_corporation_membership.v1 ' +
  // v1.14.0 — corp data scopes so a Director can read THEIR OWN corp's
  // blueprints/assets/jobs directly (dynamic any-corp model; no admin setup).
  'esi-corporations.read_blueprints.v1 ' +
  'esi-assets.read_corporation_assets.v1 ' +
  'esi-industry.read_corporation_jobs.v1 ' +
  // v1.17.0 — active implants (industry hardwirings affect build time / ISK-hr).
  'esi-clones.read_implants.v1 ' +
  // v1.32.0 — jump clone list (implant selector lets user model a different clone).
  'esi-clones.read_clones.v1 ' +
  // v1.27.0 — active market orders (station trading My Orders panel + undercut alerts).
  'esi-markets.read_character_orders.v1 ' +
  // v1.28.0 — C-J6MT Keepstar structure market (alliance trade hub).
  'esi-markets.structure_markets.v1 ' +
  // v1.36.0 — LP balances per corp (LP Store tab).
  'esi-characters.read_loyalty.v1 ' +
  // v1.37.0 — structure names for Assets tab (requires docking access).
  'esi-universe.read_structures.v1';

const SESSION_TOKEN_KEY    = 'forge_token';
const STANDINGS_RETRY_MS   = 1500;
const SESSION_STATE_KEY    = 'forge_oauth_state';
const ALT_TOKENS_KEY       = 'forge_alt_tokens';
const ADDING_ALT_KEY       = 'forge_adding_alt';
const SESSION_START_KEY    = 'forge_session_start';
// "Remember my characters" — set right before the SSO redirect for an alt-add
// if the main's remember preference is on; read (and cleared) on the OAuth
// callback to decide whether to ask the server to capture this alt's refresh
// token. Survives the redirect the same way ADDING_ALT_KEY does.
const REMEMBER_ADD_KEY     = 'forge_remember_this_add';
// One-shot marker for the "Welcome back" restore popup — set the first time
// it's shown (or dismissed) this browser tab session, AND pre-emptively right
// before an alt-add SSO redirect (see addCharacter below). That second part
// matters: adding an alt reloads the whole page just like a fresh login does,
// and without marking it here first, the popup would pop up again right after
// adding an alt — a jarring interruption mid-workflow, reported by the user.
// Exported so App.tsx (which owns the actual show/hide state) reads/writes
// the same key instead of a duplicated string literal.
export const REMEMBER_PROMPT_SHOWN_KEY = 'forge_remember_prompt_shown';

const INACTIVITY_TIMEOUT_MS = 20 * 60 * 1000; // 20 min
const ABSOLUTE_TIMEOUT_MS   = 60 * 60 * 1000; // 1 hour; api/tokenKeeper renews the 20-minute EVE token meanwhile

const ACTIVITY_EVENTS = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'] as const;


// ── Types ────────────────────────────────────────────────────────────────────

export type AuthStatus = 'idle' | 'exchanging' | 'loading' | 'authed' | 'error';

export interface LoadStep {
  label:   string;
  status:  'ok' | 'warn' | 'err' | 'pending';
  detail?: string;
}

/** Standings data stored for accurate combined-session re-POST in App.tsx */
export type StandingsData = {
  factions: Record<number, number>;
  corps:    Record<number, number>;
};

type EsiStanding = { from_id: number; from_type: string; standing: number };

export interface AuthState {
  status:           AuthStatus;
  token:            string | null;
  character:        CharacterInfo | null;
  blueprints:       EsiBlueprint[];
  assets:           EsiAsset[];
  skills:           Array<{ skill_id: number; active_skill_level: number }>;
  /** v1.17.1 — primary character's active implant type_ids (for the True Profit implant selector) */
  implants:         number[];
  /** v1.32.0 — jump clones with their implants (for the clone-based implant selector) */
  jumpClones:       JumpClone[];
  hasStandingsScope: boolean;
  /** Primary character standings — exposed so App.tsx can include them in combined re-POST */
  primaryStandings: StandingsData | null;
  /** Whether the primary character has docking rights at C-J6MT Keepstar. Defaults true (fail-open). */
  canDockKeestar:   boolean;
  error:            string | null;
  loadStep:         string;
  dataLog:          LoadStep[];
  altCharacters:    AltCharacter[];
  addingAlt:        boolean;
  /** Whether the current main character has "Remember my characters" turned on (server-authoritative) */
  rememberEnabled:      boolean;
  /** Whether the server has FORGE_REMEMBER_KEY configured at all — false hides the feature entirely */
  rememberConfigured:   boolean;
  /** Alts remembered under the current main, for the manage-characters list and the login-time restore prompt */
  rememberedCharacters: RememberedCharacter[];
  /** Why the last alt (or the setting) was not saved */
  rememberError:        string | null;
  /** True when the server could not be asked whether remembering is on */
  rememberUnknown:      boolean;
  makePrimary:      (characterId: number) => void;
  /** Rises each time "Refresh my data" reads something new. */
  dataVersion:      number;
  /** Reads assets, blueprints, jobs and wallet again for every loaded character; false if any failed. */
  refreshData:      () => Promise<boolean>;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Decode a JWT payload without verifying the signature (verification happens server-side).
 * Uses TextDecoder so non-ASCII character names (accents etc.) are handled correctly;
 * atob() alone produces Latin-1 corruption for multi-byte UTF-8 sequences.
 */
function decodeJwtPayload(token: string): Record<string, unknown> {
  const part = token.split('.')[1];
  if (!part) throw new Error('Malformed JWT: missing payload segment');
  const padded = part.replace(/-/g, '+').replace(/_/g, '/');
  const pad    = '=='.slice(0, (4 - (padded.length % 4)) % 4);
  const bytes  = Uint8Array.from(atob(padded + pad), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
}

/** Extract numeric characterId from EVE JWT sub claim ("CHARACTER:EVE:12345678") */
function characterIdFromJwt(token: string): number {
  const payload = decodeJwtPayload(token);
  const sub     = payload.sub as string;
  return parseInt(sub.replace('CHARACTER:EVE:', ''), 10);
}

/** Generate a cryptographically random state string for CSRF protection */
function generateState(): string {
  const arr = new Uint8Array(16);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** ESI industry jobs → the ones holding a slot (active, paused, ready), with product names resolved (shared by the
 *  primary and alt loaders). Paused and finished-but-not-delivered jobs still occupy their slot in game. */
async function toActiveJobs(esiJobs: EsiJob[]): Promise<ActiveJob[]> {
  // Skip jobs missing product_type_id (edge case for some activity types); names resolve in one deduplicated batch.
  const active  = esiJobs.filter((j) => SLOT_HOLDING_STATUSES.has(j.status) && j.product_type_id != null);
  const nameMap = await resolveTypeNames(active.map((j) => j.product_type_id));
  return active.map((job) => {
    const { label, done } = jobTimeRemaining(job.end_date, job.status);
    return {
      name:            nameMap.get(job.product_type_id) ?? `Item #${job.product_type_id}`,
      typeId:          job.product_type_id,
      quantity:        job.runs,
      remaining:       label,
      done,
      activityId:      job.activity_id,
      endDate:         job.end_date,
      facilityId:      job.facility_id,
      blueprintTypeId: job.blueprint_type_id,
      cost:            job.cost,
      status:          job.status,
    };
  });
}

/** Read saved alt tokens from sessionStorage */
function getSavedAltTokens(): string[] {
  try {
    return JSON.parse(sessionStorage.getItem(ALT_TOKENS_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}

/** Write alt tokens back to sessionStorage */
function saveAltTokens(tokens: string[]): void {
  sessionStorage.setItem(ALT_TOKENS_KEY, JSON.stringify(tokens));
}

/**
 * Resolve item names via the bulk ESI /universe/names/ POST endpoint (max 1000 IDs per call).
 * Much faster than N individual GETs, and handles newer items/SKINs that individual
 * type endpoints may not return a name for. Falls back to "Item #<id>" on any failure.
 */
async function resolveTypeNames(typeIds: number[]): Promise<Map<number, string>> {
  const uniqueIds = [...new Set(typeIds)];
  if (uniqueIds.length === 0) return new Map();
  const map = new Map<number, string>();
  for (let i = 0; i < uniqueIds.length; i += 1000) {
    const chunk = uniqueIds.slice(i, i + 1000);
    try {
      const res = await fetch(
        'https://esi.evetech.net/latest/universe/names/?datasource=tranquility',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(chunk) }
      );
      if (res.ok) {
        const data = await res.json() as Array<{ id: number; name: string }>;
        data.forEach(d => map.set(d.id, d.name));
      }
    } catch { /* silent — fallback below */ }
  }
  uniqueIds.forEach(id => { if (!map.has(id)) map.set(id, `Item #${id}`); });
  return map;
}

type SkillsReply = { skills: Array<{ skill_id: number; active_skill_level: number }>; total_sp: number };

/** Marks a request as handled, so one that fails before it is awaited is not reported as unhandled. */
function started<T>(p: Promise<T>): Promise<T> {
  p.catch(() => {});
  return p;
}

async function fetchStandings(cid: number, acc: string): Promise<EsiStanding[]> {
  const get = () => esiGet<EsiStanding[]>(`/characters/${cid}/standings/`, acc);
  try {
    return await get();
  } catch (e) {
    if (esiErrorStatus(e) === 403) throw e;
    // One retry: a rate limit or ESI blip during the login burst should not cost the standings.
    await new Promise((r) => setTimeout(r, STANDINGS_RETRY_MS));
    return get();
  }
}

function toStandings(raw: EsiStanding[]): StandingsData {
  const data: StandingsData = { factions: {}, corps: {} };
  for (const s of raw) {
    if (s.from_type === 'faction')  data.factions[s.from_id] = s.standing;
    if (s.from_type === 'npc_corp') data.corps[s.from_id]    = s.standing;
  }
  return data;
}

/** The ESI data every character needs, all requested at once (shared by the primary and alt loaders). */
function fetchCharacterEsi(cid: number, acc: string) {
  const blueprints = started(esiFetchAll<EsiBlueprint>(`/characters/${cid}/blueprints/`, acc));
  // Fire-and-forget: warm the bp/bpc icon cache as soon as the blueprints are known, rather than at the end of login.
  blueprints.then((b) => { if (b.length > 0) apiPost('/api/warm-blueprint-icons', { blueprints: b }, acc).catch(() => {}); }, () => {});
  return {
    blueprints,
    info:      started(esiGet<EsiCharacter>(`/characters/${cid}/`, acc)),
    assets:    started(esiFetchAll<EsiAsset>(`/characters/${cid}/assets/`, acc)),
    wallet:    started(esiGet<number>(`/characters/${cid}/wallet/`, acc)),
    jobs:      started(esiGet<EsiJob[]>(`/characters/${cid}/industry/jobs/?include_completed=true`, acc).then(toActiveJobs)),
    skills:    started(esiGet<SkillsReply>(`/characters/${cid}/skills/`, acc)),
    standings: started(fetchStandings(cid, acc)),
    implants:  started(esiGet<number[]>(`/characters/${cid}/implants/`, acc)),
  };
}

// ── Hook ─────────────────────────────────────────────────────────────────────

export function useAuth(): AuthState & {
  login:           () => void;
  logout:          () => void;
  addCharacter:    () => void;
  removeCharacter: (characterId: number) => void;
  setRemember:                (enabled: boolean) => Promise<void>;
  restoreRememberedCharacters: (characterIds: number[]) => Promise<{ characterId: number; name: string; error?: string }[]>;
  forgetRememberedCharacter:   (characterId: number) => Promise<void>;
  forgetAllRemembered:         () => Promise<void>;
} {
  const [status,            setStatus]            = useState<AuthStatus>('idle');
  const [token,             setToken]             = useState<string | null>(null);
  const [character,         setCharacter]         = useState<CharacterInfo | null>(null);
  const [blueprints,        setBlueprints]        = useState<EsiBlueprint[]>([]);
  const [assets,            setAssets]            = useState<EsiAsset[]>([]);
  const [skills,            setSkills]            = useState<Array<{ skill_id: number; active_skill_level: number }>>([]);
  // v1.17.1 — primary character's active implant type_ids (for the True Profit implant selector)
  const [implants,          setImplants]          = useState<number[]>([]);
  // v1.32.0 — jump clones with their implants (for the clone-based implant selector)
  const [jumpClones,        setJumpClones]        = useState<JumpClone[]>([]);
  // Assumed granted until ESI answers 403: an unknown state (not loaded yet, ESI down) must not show the re-auth banner.
  const [hasStandingsScope, setHasStandingsScope] = useState(true);
  const [primaryStandings,  setPrimaryStandings]  = useState<StandingsData | null>(null);
  const [canDockKeestar,    setCanDockKeestar]    = useState(true);
  const [error,             setError]             = useState<string | null>(null);
  const [loadStep,          setLoadStep]          = useState('');
  const [dataLog,           setDataLog]           = useState<LoadStep[]>([]);

  // v1.5 — Alt character state
  const [altCharacters, setAltCharacters] = useState<AltCharacter[]>([]);
  const [addingAlt,     setAddingAlt]     = useState(false);

  // "Remember my characters" state — server-authoritative; fetched once the
  // primary is authed (see the effect near the bottom of this hook).
  const [rememberEnabled,      setRememberEnabledState]  = useState(false);
  const [rememberConfigured,   setRememberConfigured]    = useState(true); // assume yes until told otherwise (avoids a flash of "unavailable")
  const [rememberedCharacters, setRememberedCharacters]  = useState<RememberedCharacter[]>([]);
  const [rememberError,        setRememberError]         = useState<string | null>(null);
  const [rememberUnknown,      setRememberUnknown]       = useState(false); // status could not be read: not the same as off

  /**
   * Tracks characterIds of in-flight alt loads to prevent duplicate concurrent
   * loads of the same character (race condition on session restore).
   */
  const inFlightAltsRef    = useRef<Set<number>>(new Set());
  /**
   * Tracks characterIds of removed alts so an in-flight load completing after
   * removal doesn't write stale data back into state.
   */
  const altCancelledRef    = useRef<Set<number>>(new Set());
  const inactivityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const absoluteTimerRef   = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Session timeout ───────────────────────────────────────────────────────

  const resetInactivityTimer = useCallback(() => {
    if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
    inactivityTimerRef.current = setTimeout(() => {
      window.dispatchEvent(new Event('forge:session-expired'));
    }, INACTIVITY_TIMEOUT_MS);
  }, []);

  useEffect(() => {
    if (status !== 'authed') return;

    const now        = Date.now();
    const savedStart = parseInt(sessionStorage.getItem(SESSION_START_KEY) ?? '0', 10);
    const sessionStart = savedStart > 0 ? savedStart : now;
    if (!savedStart) sessionStorage.setItem(SESSION_START_KEY, String(now));

    const remaining = ABSOLUTE_TIMEOUT_MS - (now - sessionStart);
    if (remaining <= 0) {
      window.dispatchEvent(new Event('forge:session-expired'));
      return;
    }

    absoluteTimerRef.current = setTimeout(() => {
      window.dispatchEvent(new Event('forge:session-expired'));
    }, remaining);

    resetInactivityTimer();
    ACTIVITY_EVENTS.forEach(e => window.addEventListener(e, resetInactivityTimer, { passive: true }));

    return () => {
      if (absoluteTimerRef.current)   clearTimeout(absoluteTimerRef.current);
      if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
      ACTIVITY_EVENTS.forEach(e => window.removeEventListener(e, resetInactivityTimer));
    };
  }, [status, resetInactivityTimer]);

  // ── loadCharacterData ──────────────────────────────────────────────────────

  const loadCharacterData = useCallback(async (acc: string) => {
    setToken(acc);
    setStatus('loading');

    const log: LoadStep[] = [];
    const addLog = (label: string, st: LoadStep['status'], detail?: string) => {
      log.push({ label, status: st, detail });
      setDataLog([...log]);
    };

    try {
      // ── 1. Decode JWT → characterId ──────────────────────────────────────
      const cid = characterIdFromJwt(acc);

      // Everything is requested at once; the steps below only read the replies, in a fixed order for the log.
      const esi = fetchCharacterEsi(cid, acc);
      type Planet = {
        planet_id: number; planet_type: string; upgrade_level: number;
        num_pins: number; solar_system_id: number; last_update: string;
      };
      const planetsReq = started(esiGet<Planet[]>(`/characters/${cid}/planets/`, acc));
      const clonesReq  = started(esiGet<{
        jump_clones: Array<{ jump_clone_id: number; location_id: number; location_type: string; implants: number[] }>;
      }>(`/characters/${cid}/clones/`, acc));
      const lpReq = started(fetch('/api/lp-balance', { headers: { Authorization: `Bearer ${acc}` } }));
      const ksReq = started(fetch('/api/can-dock-keepstar', { headers: { Authorization: `Bearer ${acc}` } }));

      // ── 2. Character info ─────────────────────────────────────────────────
      setLoadStep('Loading character…');
      const charInfo = await esi.info;
      addLog('Character', 'ok', charInfo.name);

      // ── 3. Assets ─────────────────────────────────────────────────────────
      setLoadStep('Scanning asset hold…');
      let aData: EsiAsset[] = [];
      try {
        aData = await esi.assets;
        setAssets(aData);
        addLog('Assets', aData.length > 0 ? 'ok' : 'warn',
          `${aData.length} stacks${aData.length === 0 ? ' — check scopes or corp hangar' : ''}`);
      } catch (e) {
        addLog('Assets', 'err', (e as Error).message);
      }

      // ── 4. Blueprints ─────────────────────────────────────────────────────
      setLoadStep('Cataloguing blueprints…');
      let bData: EsiBlueprint[] = [];
      try {
        bData = await esi.blueprints;
        setBlueprints(bData);
        addLog('Blueprints', bData.length > 0 ? 'ok' : 'warn',
          `${bData.length} blueprints${bData.length === 0 ? ' — check scopes or corp hangar' : ''}`);
      } catch (e) {
        addLog('Blueprints', 'err', (e as Error).message);
      }

      // ── 5. Wallet ─────────────────────────────────────────────────────────
      setLoadStep('Reading wallet…');
      let wallet = 0;
      try {
        wallet = await esi.wallet;
        addLog('Wallet', 'ok', `${(wallet / 1e9).toFixed(2)}B ISK`);
      } catch (e) {
        addLog('Wallet', 'err', (e as Error).message);
      }

      // ── 6. Industry jobs ──────────────────────────────────────────────────
      setLoadStep('Checking industry jobs…');
      let activeJobs: ActiveJob[] = [];
      try {
        activeJobs = await esi.jobs;
        addLog('Industry Jobs', 'ok', `${activeJobs.length} active`);
      } catch (e) {
        addLog('Industry Jobs', 'err', (e as Error).message);
      }

      // ── 7. Character skills ────────────────────────────────────────────────
      setLoadStep('Scanning skills…');
      let skillData: Array<{ skill_id: number; active_skill_level: number }> = [];
      let totalSp = 0;
      try {
        const skillsResponse = await esi.skills;
        skillData = skillsResponse.skills ?? [];
        totalSp   = skillsResponse.total_sp ?? 0;
        setSkills(skillData);
        addLog('Skills', 'ok', `${skillData.length} trained · ${(totalSp / 1_000_000).toFixed(1)}M SP`);
      } catch (e) {
        addLog('Skills', 'err', (e as Error).message);
      }

      // ── 8. PI colonies ────────────────────────────────────────────────────────
      // Fetches the player's active planet colonies: planet type, CCU upgrade level,
      // and number of pins (structures). Used by the AI to reason about PI capacity.
      // Gracefully degrades — a missing scope or ESI error just leaves planetData empty.
      setLoadStep('Loading PI colonies…');
      let planetData: Planet[] = [];
      try {
        planetData = await planetsReq;
        addLog('PI Colonies', 'ok', `${planetData.length} planet${planetData.length !== 1 ? 's' : ''}`);
      } catch (e) {
        // 403 = scope not yet granted (old session); other errors = ESI issue
        addLog('PI Colonies', 'warn', `Not loaded — ${(e as Error).message}`);
      }

      // ── 9. Character standings (for broker fee accuracy) ──────────────────
      setLoadStep('Loading standings…');
      let standingsData: StandingsData = { factions: {}, corps: {} };
      let standingsScopeGranted        = false;
      try {
        const rawStandings = await esi.standings;
        standingsData = toStandings(rawStandings);
        standingsScopeGranted = true;
        setHasStandingsScope(true);
        setPrimaryStandings(standingsData);
        addLog('Standings', 'ok', `${rawStandings.length} entries`);
      } catch (e) {
        // Only mark the scope as denied on a definitive 403 response.
        // A transient ESI outage (5xx, timeout) must not permanently show the
        // re-auth banner to users who already granted the scope. (The status is read from the
        // "ESI <status>:" prefix: the message also holds the character id, which can contain "403".)
        if (esiErrorStatus(e) === 403) {
          addLog('Standings', 'warn', 'Scope not granted — broker fee uses skills only');
          setHasStandingsScope(false);
          setPrimaryStandings(null);
        } else {
          addLog('Standings', 'warn',
            `ESI unavailable — standings not loaded (${(e as Error).message})`);
          // Leave hasStandingsScope at its current value; don't force a re-auth prompt
        }
      }

      // ── 9b. Active implants (industry hardwirings → build time / ISK-hr) ──
      // Returns an array of plugged-in implant type_ids. Graceful: a missing
      // scope (old session) just leaves the list empty.
      setLoadStep('Loading implants…');
      let implantData: number[] = [];
      try {
        implantData = await esi.implants;
        setImplants(implantData);
        addLog('Implants', 'ok', `${implantData.length} plugged in`);
      } catch (e) {
        addLog('Implants', 'warn', `Not loaded — ${(e as Error).message}`);
      }

      // ── 9c. Jump clones (for clone-based implant selector) ────────────────
      // Returns list of jump clones with their installed implants.
      // Graceful: old sessions without read_clones scope just leave the list empty.
      setLoadStep('Loading jump clones…');
      try {
        const clonesData = await clonesReq;
        const parsed: JumpClone[] = (clonesData.jump_clones ?? []).map(c => ({
          jumpCloneId:  c.jump_clone_id,
          locationId:   c.location_id,
          locationType: c.location_type,
          implants:     c.implants ?? [],
        }));
        setJumpClones(parsed);
        addLog('Jump Clones', 'ok', `${parsed.length} clone${parsed.length !== 1 ? 's' : ''}`);
      } catch (e) {
        addLog('Jump Clones', 'warn', `Not loaded — ${(e as Error).message}`);
      }

      // ── 9d. LP balances (loyalty points per NPC corp) ────────────────────
      setLoadStep('Loading LP balances…');
      let lpPoints: import('../types').LPPoint[] = [];
      try {
        const lpRes = await lpReq;
        if (lpRes.ok) {
          const lpData = await lpRes.json();
          lpPoints = lpData.balances || [];
          addLog('LP Balances', 'ok', `${lpPoints.length} corp${lpPoints.length !== 1 ? 's' : ''} with LP`);
        } else if (lpRes.status === 403) {
          addLog('LP Balances', 'warn', 'Scope not yet granted — re-login to enable LP Wallet');
        } else {
          addLog('LP Balances', 'warn', `ESI ${lpRes.status}`);
        }
      } catch (e) {
        addLog('LP Balances', 'warn', `Not loaded — ${(e as Error).message}`);
      }

      // ── 9e. Keepstar docking rights ───────────────────────────────────────
      // Probes the structure market endpoint (esi-markets.structure_markets.v1, already granted).
      // ESI returns 403 if the character lacks docking rights; any other result → fail-open (true).
      // This controls whether C-J6MT appears in hub selectors across the app.
      setLoadStep('Checking Keepstar access…');
      try {
        const ksRes = await ksReq;
        if (ksRes.ok) {
          const ksData = await ksRes.json();
          setCanDockKeestar(ksData.canDock !== false);
          addLog('Keepstar Access', ksData.canDock !== false ? 'ok' : 'warn',
            ksData.canDock !== false ? 'Docking rights confirmed' : 'No docking rights — C-J6MT hidden');
        }
        // Non-ok from our own server → fail-open, no log entry needed
      } catch {
        // Network error → fail-open
      }

      // ── Build CharacterInfo ──────────────────────────────────────────────
      // blueprints locked in Asset Safety can't be used, so they aren't counted
      const safeP = splitAssetSafety(aData);
      const usableBpP = safeP.safetyIds.size === 0 ? bData : bData.filter((b) => !isInAssetSafety(b, safeP.safetyIds));
      const bpoCount = usableBpP.filter((bp) => bp.runs === -1).length;
      setCharacter({
        characterId:    cid,
        name:           charInfo.name,
        walletISK:      wallet,
        activeJobCount: activeJobs.length,
        blueprintCount: usableBpP.length,
        bpoCount,
        activeJobs,
        lpPoints,
      });

      // ── 10. Cache session on FORGE server (required for AI chat) ──────────
      setLoadStep('Caching session data…');
      try {
        // Items locked in Asset Safety can't be used for manufacturing, so the server never sees them.
        const safe = splitAssetSafety(aData);
        await apiPost('/api/session-data', {
          assets:    safe.usable,
          blueprints: safe.safetyIds.size === 0 ? bData : bData.filter((b) => !isInAssetSafety(b, safe.safetyIds)),
          prices:    {},
          wallet,
          jobs:      activeJobs,
          skills:    skillData,
          total_sp:  totalSp,
          standings: standingsScopeGranted ? standingsData : null,
          planets:   planetData,
          implants:  implantData,
        }, acc);
        addLog('Session', 'ok', 'Cached on server (2hr expiry)');
      } catch (e) {
        addLog('Session', 'warn',
          `Cache failed — AI chat may not work: ${(e as Error).message}`);
        console.warn('Session cache failed:', e);
      }

      sessionStorage.setItem(SESSION_TOKEN_KEY, acc);
      setStatus('authed');

    } catch (e) {
      setError((e as Error).message);
      setStatus('error');
    }
  }, []);

  // ── refreshData ──────────────────────────────────────────────────────────
  // A quiet re-read. Per character it is all or nothing: a failed request must never blank what is held.
  const [dataVersion, setDataVersion] = useState(0);
  const refreshData = useCallback(async () => {
    if (!token) return false;
    const read = async (acc: string) => {
      const cid = characterIdFromJwt(acc);
      const [aData, bData, walletISK, activeJobs] = await Promise.all([
        esiFetchAll<EsiAsset>(`/characters/${cid}/assets/`, acc),
        esiFetchAll<EsiBlueprint>(`/characters/${cid}/blueprints/`, acc),
        esiGet<number>(`/characters/${cid}/wallet/`, acc),
        esiGet<EsiJob[]>(`/characters/${cid}/industry/jobs/?include_completed=true`, acc).then(toActiveJobs),
      ]);
      const safe = splitAssetSafety(aData);
      const usable = safe.safetyIds.size === 0 ? bData : bData.filter((b) => !isInAssetSafety(b, safe.safetyIds));
      return {
        cid, aData, bData,
        counts: { walletISK, activeJobs, activeJobCount: activeJobs.length, blueprintCount: usable.length,
          bpoCount: usable.filter((b) => b.runs === -1).length },
      };
    };
    const results = await Promise.allSettled(
      [token, ...altCharacters.filter((a) => !a.loading && !a.error).map((a) => a.token)].map(read));
    results.forEach((r, i) => {
      if (r.status !== 'fulfilled') return;
      const { cid, aData, bData, counts } = r.value;
      if (i === 0) {
        setAssets(aData);
        setBlueprints(bData);
        setCharacter((c) => (c ? { ...c, ...counts } : c));
      } else {
        setAltCharacters((prev) => prev.map((a) => (a.characterId === cid ? { ...a, ...counts, assets: aData, blueprints: bData } : a)));
      }
    });
    if (results.some((r) => r.status === 'fulfilled')) setDataVersion((v) => v + 1);
    return results.every((r) => r.status === 'fulfilled');
  }, [token, altCharacters]);

  // ── loadAltCharacterData ─────────────────────────────────────────────────
  //
  // v1.5 — Loads an additional character and merges it into altCharacters[].
  // All ESI requests run in parallel (Promise.allSettled) for fast alt loading.
  // Guards against: invalid tokens, adding the primary as alt, and concurrent
  // duplicate loads of the same character (race condition on session restore).

  const loadAltCharacterData = useCallback(async (acc: string) => {
    // ── Decode token ────────────────────────────────────────────────────────
    let cid: number;
    try {
      cid = characterIdFromJwt(acc);
    } catch {
      console.warn('Invalid alt token — skipping');
      return;
    }

    // ── Guard 1: don't add primary character as an alt ─────────────────────
    // Decode the saved primary token to get its characterId for comparison.
    const primaryToken = sessionStorage.getItem(SESSION_TOKEN_KEY);
    if (primaryToken) {
      try {
        if (characterIdFromJwt(primaryToken) === cid) {
          console.warn(`Character ${cid} is already the primary — skipping alt load`);
          return;
        }
      } catch {
        // Malformed primary token — let it fail elsewhere; don't block alt load
      }
    }

    // ── Guard 2: prevent duplicate concurrent loads ─────────────────────────
    // A fresh load supersedes any prior cancellation for the same character.
    altCancelledRef.current.delete(cid);
    if (inFlightAltsRef.current.has(cid)) return;
    inFlightAltsRef.current.add(cid);

    // ── Add stub so UI shows a loading card immediately ────────────────────
    const stub: AltCharacter = {
      characterId: cid, name: `Character #${cid}`, token: acc,
      blueprints: [], assets: [], skills: [], activeJobs: [],
      walletISK: 0, blueprintCount: 0, bpoCount: 0, activeJobCount: 0,
      hasStandingsScope: false, loading: true, error: null,
    };
    setAltCharacters((prev) => {
      // Functional-updater dedup: don't add if the card is already present
      if (prev.some((a) => a.characterId === cid)) return prev;
      return [...prev, stub];
    });

    // ── Persist token ───────────────────────────────────────────────────────
    const saved = getSavedAltTokens();
    if (!saved.includes(acc)) saveAltTokens([...saved, acc]);

    try {
      // All requests fire simultaneously.
      const esi = fetchCharacterEsi(cid, acc);
      const [
        charInfoResult,
        aDataResult,
        bDataResult,
        walletResult,
        jobsResult,
        skillsResult,
        standingsResult,
        implantsResult,
      ] = await Promise.allSettled([
        esi.info, esi.assets, esi.blueprints, esi.wallet, esi.jobs, esi.skills, esi.standings,
        // The alt's implants matter when it is the refiner (a Reprocessing RX implant lifts the yield). Missing scope = unknown.
        esi.implants,
      ]);

      // Extract fulfilled values with safe fallbacks
      const charInfo  = charInfoResult.status  === 'fulfilled' ? charInfoResult.value  : null;
      const aData     = aDataResult.status     === 'fulfilled' ? aDataResult.value     : [];
      const bData     = bDataResult.status     === 'fulfilled' ? bDataResult.value     : [];
      const wallet    = walletResult.status    === 'fulfilled' ? walletResult.value    : 0;
      const activeJobs = jobsResult.status     === 'fulfilled' ? jobsResult.value      : [];
      const skillData = skillsResult.status    === 'fulfilled'
        ? (skillsResult.value.skills ?? [])
        : [];
      const rawStandings = standingsResult.status === 'fulfilled'
        ? standingsResult.value
        : null;

      const standingsData = toStandings(rawStandings ?? []);
      const standingsScopeGranted = rawStandings !== null;

      // We deliberately do NOT post the full session-data here for the alt's own token: App.tsx fires
      // one debounced combined re-POST (under the primary's token) once all alts finish loading, and
      // per-alt full sessions would hit the rate limit in the login burst and run structure discovery.
      // What each alt DOES need on its own is its skills and standings: when it is picked as the "fee
      // character" in the item panel, the server prices True Profit with that character's levels, and
      // without them it would fall back to level 0. This is a small, separate request.
      if (skillData.length > 0) {
        apiPost('/api/skill-snapshot', {
          skills:    skillData,
          standings: standingsScopeGranted ? standingsData : null,
          implants:  implantsResult.status === 'fulfilled' ? implantsResult.value : undefined,
        }, acc).catch(() => { /* non-fatal: the panel then says the skills aren't loaded */ });
      }

      const safeA = splitAssetSafety(aData);
      const usableBpA = safeA.safetyIds.size === 0 ? bData : bData.filter((b) => !isInAssetSafety(b, safeA.safetyIds));
      const bpoCount = usableBpA.filter((bp) => bp.runs === -1).length;

      // ── Replace stub with fully-loaded alt (if not removed mid-load) ──────
      if (!altCancelledRef.current.has(cid)) {
        setAltCharacters((prev) => prev.map((a) =>
          a.characterId !== cid ? a : {
            characterId: cid,
            name:        charInfo?.name ?? `Character #${cid}`,
            token:       acc,
            blueprints:  bData,
            assets:      aData,
            skills:      skillData,
            activeJobs,
            walletISK:        wallet,
            blueprintCount:   usableBpA.length,
            bpoCount,
            activeJobCount:   activeJobs.length,
            hasStandingsScope: standingsScopeGranted,
            loading: false,
            error:   null,
          }
        ));
      }
    } catch (e) {
      if (!altCancelledRef.current.has(cid)) {
        setAltCharacters((prev) => prev.map((a) =>
          a.characterId !== cid ? a : { ...a, loading: false, error: (e as Error).message }
        ));
      }
    } finally {
      inFlightAltsRef.current.delete(cid);
    }
  }, []);

  // ── OAuth callback + saved-token check on mount ───────────────────────────

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code   = params.get('code');
    const state  = params.get('state');

    // Read and ALWAYS clear the adding-alt flag before any branching.
    // If the user cancelled the EVE SSO flow (redirected back without code/state),
    // the flag would otherwise persist indefinitely and misroute the next primary login.
    const isAddingAlt = sessionStorage.getItem(ADDING_ALT_KEY) === 'true';
    sessionStorage.removeItem(ADDING_ALT_KEY);

    if (code && state) {
      // ── Handle OAuth callback ────────────────────────────────────────────
      window.history.replaceState({}, '', window.location.pathname);

      const savedState = sessionStorage.getItem(SESSION_STATE_KEY);
      sessionStorage.removeItem(SESSION_STATE_KEY);

      if (!savedState || state !== savedState) {
        setError('OAuth state mismatch — possible CSRF. Please try logging in again.');
        setStatus('error');
        return;
      }

      const redirectUri = window.location.origin + window.location.pathname;

      if (isAddingAlt) {
        // "Remember my characters" was on when this add started — ask the
        // server to capture this alt's refresh token too. Requires the main's
        // own token as auth (proves the main is logged in); the server
        // double-checks its own stored preference before persisting anything.
        const wantsRemember = sessionStorage.getItem(REMEMBER_ADD_KEY) === 'true';
        sessionStorage.removeItem(REMEMBER_ADD_KEY);
        const primaryToken = sessionStorage.getItem(SESSION_TOKEN_KEY);

        // Alt login: exchange token and load as alt (non-blocking)
        apiPost<{ access_token: string; error_description?: string; rememberError?: string }>(
          '/api/eve-token',
          { code, redirect_uri: redirectUri, ...(wantsRemember ? { remember: true } : {}) },
          wantsRemember && primaryToken ? primaryToken : undefined
        )
          .then((data) => {
            if (!data.access_token) {
              throw new Error(data.error_description ?? 'No token returned');
            }
            if (data.rememberError) {
              setRememberError(data.rememberError === 'Invalid or expired token'
                ? 'That character was not saved: your main login has expired. Log out, log in again, then add it again.'
                : `That character was not saved: ${data.rememberError}`);
            }
            return loadAltCharacterData(data.access_token);
          })
          .catch((e: Error) => console.warn('Alt login failed:', e.message));

        // ── Critical: resume the primary session ─────────────────────────────
        // Redirecting to EVE SSO unmounts the entire React app — all useState is
        // gone. The primary token survives in sessionStorage but without this block
        // the isAddingAlt branch returned before reaching the "resume saved session"
        // section, leaving status='idle' and showing the login screen.
        if (primaryToken) {
          loadCharacterData(primaryToken)
            .then(() => {
              // Restore any other saved alts that were already loaded before the
              // redirect (the new alt is handled by loadAltCharacterData above).
              getSavedAltTokens().forEach((t) => loadAltCharacterData(t));
            })
            .catch((e: Error) => {
              sessionStorage.removeItem(SESSION_TOKEN_KEY);
              setError(`Session expired: ${e.message}`);
              setStatus('idle');
            });
        }
        return;
      }

      // Primary login
      setStatus('exchanging');
      setLoadStep('Verifying login with EVE…');

      apiPost<{ access_token: string; error_description?: string }>(
        '/api/eve-token',
        { code, redirect_uri: redirectUri }
      )
        .then((data) => {
          if (!data.access_token) {
            throw new Error(data.error_description ?? 'Token exchange returned no token');
          }
          return loadCharacterData(data.access_token);
        })
        .catch((e: Error) => {
          setError(e.message);
          setStatus('error');
        });

      return;
    }

    // ── Resume saved session ───────────────────────────────────────────────
    const saved = sessionStorage.getItem(SESSION_TOKEN_KEY);
    if (saved) {
      loadCharacterData(saved)
        .then(() => {
          // After primary loads, restore alts in parallel
          getSavedAltTokens().forEach((t) => loadAltCharacterData(t));
        })
        .catch((e: Error) => {
          sessionStorage.removeItem(SESSION_TOKEN_KEY);
          setError(`Session expired: ${e.message}`);
          setStatus('idle');
        });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── addCharacter ──────────────────────────────────────────────────────────

  const addCharacter = useCallback(() => {
    const state       = generateState();
    const redirectUri = window.location.origin + window.location.pathname;

    sessionStorage.setItem(SESSION_STATE_KEY, state);
    sessionStorage.setItem(ADDING_ALT_KEY, 'true');
    // When the setting could not be read, still ask: the server applies its own stored preference.
    if (rememberEnabled || rememberUnknown) sessionStorage.setItem(REMEMBER_ADD_KEY, 'true');
    // Pre-emptively mark the restore popup as "shown" for this tab session —
    // this redirect is about to reload the whole page (see REMEMBER_PROMPT_SHOWN_KEY
    // comment above), and adding a character mid-session shouldn't surface a
    // "reload your old characters?" prompt as a side effect of that reload.
    sessionStorage.setItem(REMEMBER_PROMPT_SHOWN_KEY, 'true');
    setAddingAlt(true);

    window.location.href =
      `https://login.eveonline.com/v2/oauth/authorize?${new URLSearchParams({
        response_type: 'code',
        client_id:     EVE_CLIENT_ID,
        redirect_uri:  redirectUri,
        scope:         SCOPES,
        state,
      })}`;
  }, [rememberEnabled, rememberUnknown]);

  // ── removeCharacter ───────────────────────────────────────────────────────

  const removeCharacter = useCallback((characterId: number) => {
    // Mark as cancelled so any in-flight load won't write its result back to state
    altCancelledRef.current.add(characterId);

    setAltCharacters((prev) => {
      if (!prev.some((a) => a.characterId === characterId)) return prev;
      // Remove the token from sessionStorage (inline to keep it atomic with state update)
      saveAltTokens(
        getSavedAltTokens().filter((t) => {
          try { return characterIdFromJwt(t) !== characterId; }
          catch { return true; }
        })
      );
      return prev.filter((a) => a.characterId !== characterId);
    });
  }, []);

  // ── makePrimary ───────────────────────────────────────────────────────────

  const makePrimary = useCallback((characterId: number) => {
    const currentPrimaryToken = sessionStorage.getItem(SESSION_TOKEN_KEY);
    const altTokens           = getSavedAltTokens();
    const targetIdx           = altTokens.findIndex((t) => {
      try { return characterIdFromJwt(t) === characterId; }
      catch { return false; }
    });
    if (targetIdx === -1 || !currentPrimaryToken) return;

    // Swap: new primary token replaces forge_token, old primary goes into alts
    const newPrimaryToken         = altTokens[targetIdx];
    const updatedAlts             = [...altTokens];
    updatedAlts[targetIdx]        = currentPrimaryToken;
    sessionStorage.setItem(SESSION_TOKEN_KEY, newPrimaryToken);
    saveAltTokens(updatedAlts);
    sessionStorage.removeItem(SESSION_START_KEY); // new primary gets a fresh absolute timeout

    window.location.reload();
  }, []);

  // ── "Remember my characters" ──────────────────────────────────────────────
  // All of these talk to the server as the CURRENT primary/main character —
  // the server never trusts a client-side flag alone (see captureRememberedCharacter
  // server-side, which re-checks its own stored preference before persisting
  // anything). Refresh tokens never reach this hook or the browser at all;
  // restore returns fresh access tokens only.

  const fetchRememberState = useCallback(async (primaryToken: string) => {
    try {
      const [statusRes, listRes] = await Promise.all([
        apiGet<{ enabled: boolean; configured: boolean }>('/api/remember/status', primaryToken),
        apiGet<{ characters: RememberedCharacter[] }>('/api/remember/list', primaryToken),
      ]);
      setRememberEnabledState(statusRes.enabled);
      setRememberConfigured(statusRes.configured);
      setRememberedCharacters(listRes.characters);
      setRememberUnknown(false);
    } catch {
      setRememberUnknown(true);
    }
  }, []);

  const setRemember = useCallback(async (enabled: boolean) => {
    if (!token) return;
    try {
      const res = await apiPost<{ enabled: boolean }>('/api/remember/status', { enabled }, token);
      setRememberEnabledState(res.enabled);
      setRememberUnknown(false);
      setRememberError(null);
      if (!res.enabled) setRememberedCharacters([]); // server already forgot them all
    } catch {
      setRememberError('The "remember my characters" setting was not saved. Try again.');
    }
  }, [token]);

  const restoreRememberedCharacters = useCallback(async (characterIds: number[]) => {
    if (!token || characterIds.length === 0) return [];
    const res = await apiPost<{ results: Array<{ characterId: number; name: string; access_token?: string; error?: string }> }>(
      '/api/remember/restore', { characterIds }, token
    );
    // Sequential, not fire-and-forget: each alt's load triggers a full ESI sync
    // (assets, blueprints, skills, jobs, wallet, standings, PI). Auto-restore now
    // runs on every login (not gated behind a manual click anymore), so firing
    // all of them concurrently here stacks extra ESI load on exactly the moment
    // — right after a server restart, when the precompute job and hub pollers
    // are already contending for the same ESI rate-limit budget — where it hurts
    // most (see the Oct 2026 Jita/Amarr Station Trading outage).
    for (const r of res.results) {
      if (r.access_token) await loadAltCharacterData(r.access_token);
    }
    // Refresh the list so lastUsedAt / needsReauth reflect what just happened.
    fetchRememberState(token);
    return res.results.map((r) => ({ characterId: r.characterId, name: r.name, error: r.error }));
  }, [token, loadAltCharacterData, fetchRememberState]);

  const forgetRememberedCharacter = useCallback(async (characterId: number) => {
    if (!token) return;
    await apiPost('/api/remember/forget', { characterId }, token);
    setRememberedCharacters((prev) => prev.filter((c) => c.characterId !== characterId));
  }, [token]);

  const forgetAllRemembered = useCallback(async () => {
    if (!token) return;
    await apiPost('/api/remember/forget', { all: true }, token);
    setRememberedCharacters([]);
  }, [token]);

  // Fetch remember status/list once, right after the primary successfully authenticates.
  useEffect(() => {
    if (status === 'authed' && token) fetchRememberState(token);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, token]);

  // ── login ─────────────────────────────────────────────────────────────────

  const login = useCallback(() => {
    const state       = generateState();
    const redirectUri = window.location.origin + window.location.pathname;

    sessionStorage.setItem(SESSION_STATE_KEY, state);

    window.location.href =
      `https://login.eveonline.com/v2/oauth/authorize?${new URLSearchParams({
        response_type: 'code',
        client_id:     EVE_CLIENT_ID,
        redirect_uri:  redirectUri,
        scope:         SCOPES,
        state,
      })}`;
  }, []);

  // ── logout ────────────────────────────────────────────────────────────────

  const logout = useCallback(() => {
    endSessions(); // before the tokens leave sessionStorage
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
    sessionStorage.removeItem(ALT_TOKENS_KEY);
    sessionStorage.removeItem(SESSION_START_KEY);
    setToken(null);
    setCharacter(null);
    setBlueprints([]);
    setAssets([]);
    setSkills([]);
    setImplants([]);
    setJumpClones([]);
    setHasStandingsScope(true);
    setPrimaryStandings(null);
    setCanDockKeestar(true);
    setError(null);
    setDataLog([]);
    setStatus('idle');
    setAltCharacters([]);
    setAddingAlt(false);
    altCancelledRef.current.clear();
    inFlightAltsRef.current.clear();
    // Local view only — logging out deliberately does NOT forget remembered
    // characters server-side (that's what the toggle/"Forget" buttons are
    // for). Just reset this tab's in-memory view; the next login re-fetches it.
    setRememberEnabledState(false);
    setRememberedCharacters([]);
    setRememberUnknown(false); // rememberError is kept so the login screen can show it
    // Clear the one-shot "already offered to restore" marker too. Without
    // this, a session-timeout logout followed by logging back in (same tab —
    // sessionStorage survives that) would silently never restore your alts
    // again, because the flag still said "already handled this tab session"
    // from before the timeout. A fresh login should always get a fresh chance.
    sessionStorage.removeItem(REMEMBER_PROMPT_SHOWN_KEY);
  }, []);

  // ── session-expired event listener ────────────────────────────────────────

  useEffect(() => {
    const handleExpiry = () => logout();
    window.addEventListener('forge:session-expired', handleExpiry);
    return () => window.removeEventListener('forge:session-expired', handleExpiry);
  }, [logout]);

  return {
    dataVersion,
    refreshData,
    status,
    token,
    character,
    blueprints,
    assets,
    skills,
    implants,
    jumpClones,
    hasStandingsScope,
    primaryStandings,
    canDockKeestar,
    error,
    loadStep,
    dataLog,
    altCharacters,
    addingAlt,
    rememberEnabled,
    rememberConfigured,
    rememberedCharacters,
    rememberError,
    rememberUnknown,
    login,
    logout,
    addCharacter,
    removeCharacter,
    makePrimary,
    setRemember,
    restoreRememberedCharacters,
    forgetRememberedCharacter,
    forgetAllRemembered,
  };
}
