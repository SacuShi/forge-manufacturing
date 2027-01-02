/**
 * FORGE v1.5 — Application Root
 *
 * WHAT THIS FILE DOES
 * ───────────────────
 * This is the top of the React component tree. Everything the user sees lives inside
 * the `AppShell` component defined here. It:
 *
 *   1. Owns authentication state via `useAuth` — detects whether the user is logged in,
 *      handles the EVE SSO redirect callback, and stores the bearer token.
 *
 *   2. Aggregates data from the primary character plus any alt characters the user adds,
 *      producing combined lists (allBlueprints, combinedAssets, bestSkillsArray) that
 *      the rest of the app treats as a single merged view.
 *
 *   3. Owns the selected item — when the user clicks on a row in any tab, `selectedTypeId`
 *      and `selectedName` are set here, and the RightSidebar (info panel) opens.
 *
 *   4. Owns the market data lifecycle — loads the first page on login, paginates on
 *      "load more", and re-fetches when the user changes sell/source hub.
 *
 *   5. Manages the AI chat panel — sends messages, saves history to the server, and
 *      auto-opens the panel on first login so the user gets a welcome summary.
 *
 * LAYOUT (left → right)
 * ─────────────────────
 *   LeftSidebar | [resize handle] | MainContent | [resize handle] | RightSidebar
 *
 *   RightSidebar is 0-width when no item is selected (detailOpen = false).
 *   ChatPanel slides in from the right, overlapping the content area.
 *   TickerBar is pinned to the bottom of the viewport.
 *
 * EVE CONCEPTS FOR READERS WHO DON'T PLAY EVE
 * ─────────────────────────────────────────────
 *   ISK           — EVE's in-game currency (analogous to gold in other games)
 *   Blueprint     — a recipe that lets you manufacture an item. BPO (original,
 *                   unlimited) vs BPC (copy, limited runs).
 *   ESI           — EVE's official REST API (like a real-time game data feed)
 *   Market hub    — a star system with a busy player-run market (like a stock exchange)
 *   Jita          — the most active trade hub in the game (~70% of all EVE trade)
 *   ME/TE         — Material/Time Efficiency: blueprint research levels that reduce
 *                   build costs and build time respectively
 */

import { useState, useEffect, useCallback, useMemo, useRef, type FC } from 'react';
import type {
  ChatMessage,
  MarketItem,
  ItemDetail,
  TopProfitableResponse,
  IndustrySettings,
  EsiBlueprint,
  InterHubArbRow,
  InterHubHaulResult,
  SetupSection,
} from './types';
import { OPEN_COMPONENT } from './hooks/componentLink';
import { useAuth, REMEMBER_PROMPT_SHOWN_KEY } from './hooks/useAuth';
import { useItemDetail } from './hooks/useItemDetail';
import { useBuildChoices } from './hooks/useBuildChoices';
import { useItemNames }  from './hooks/useItemNames';
import { useTrueCost }   from './hooks/useTrueCost';
import { apiGet, apiPost } from './api/client';
import { QUICK_PROMPTS }    from './data/mockData';

import Header                from './components/Header';
import LeftSidebar           from './components/LeftSidebar';
import MainContent           from './components/MainContent';
import RightSidebar          from './components/RightSidebar';
import ChatPanel             from './components/ChatPanel';
import LoginScreen           from './components/LoginScreen';
import LoadingScreen         from './components/LoadingScreen';
import RefiningPanel              from './components/RefiningPanel';
import HubBar                     from './components/HubBar';
import MakeBuyProvider            from './components/MakeBuyProvider';
import { useUseModes }            from './hooks/useUseModes';
import { useYourFigures }         from './hooks/useYourFigures';
import { usePanelChoices, setPanelChoices } from './hooks/usePanelChoices';
import { blueprintProducts }      from './utils/blueprintProduct';
import { betterBlueprint }        from './utils/blueprintChoice';
import CharacterManagementModal  from './components/CharacterManagementModal';
import { IndustrySettings as OneTimeSetupPage, HelpTab } from './components/lazyTabs';
import TradingStandalone     from './components/TradingStandalone';
import TickerBar             from './components/TickerBar';
import TickerIntro from './components/TickerIntro';
import { shouldShowTickerIntro } from './utils/tickerIntro';
import { useTickerPins, TickerContext } from './hooks/useTickerPins';
import { useCorpData }            from './hooks/useCorpData';
import { usePushNotifications }  from './hooks/usePushNotifications';
import { useDiscordNotifications } from './hooks/useDiscordNotifications';
import JobNotificationsModal     from './components/JobNotificationsModal';
import { useCharacterTabData } from './hooks/useCharacterTabData';
import { useCharacterAggregates } from './hooks/useCharacterAggregates';
import { useMarketData } from './hooks/useMarketData';
import { usePanelLayout } from './hooks/usePanelLayout';
import { useAppearance } from './hooks/useAppearance';
import { useChatActions } from './hooks/useChatActions';
import { mapToMarketItems, toItemDetail } from './utils/marketRows';
import { useCanBuildNow } from './hooks/useCanBuildNow';
import { useEscapeKey } from './hooks/useEscapeKey';

const AppShell: FC = () => {
  const auth = useAuth();
  const { names: itemNames, loading: itemNamesLoading, resolveUnknown } = useItemNames();

  const { theme, setTheme, fontSize, setFontSize, font, setFont } = useAppearance();
  const [activeTab, setActiveTab] = useState('market');
  const [chatOpen, setChatOpen] = useState(false);
  const [chatAutoOpened, setChatAutoOpened] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  // An ↗ arrow in a chain: show that component on the Components page.
  const [componentFocus, setComponentFocus] = useState<{ typeId: number; n: number } | null>(null);
  useEffect(() => {
    let n = 0;
    const open = (e: Event) => {
      setComponentFocus({ typeId: (e as CustomEvent<number>).detail, n: ++n });
      setActiveTab('components');
      if (window.innerWidth < 1200) setDetailOpen(false);   // there the info panel covers the page
    };
    window.addEventListener(OPEN_COMPONENT, open);
    return () => window.removeEventListener(OPEN_COMPONENT, open);
  }, []);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedTypeId, setSelectedTypeId] = useState<number | null>(null);
  const [selectedName, setSelectedName] = useState('');
  // Navigation stack — allows ← Back through chain drill-downs
  const [panelHistory, setPanelHistory] = useState<Array<{ typeId: number; name: string }>>([]);

  const [sessionExpired,    setSessionExpired]    = useState(false);
  const [showTickerIntro,   setShowTickerIntro]   = useState(shouldShowTickerIntro);
  const [chatMessages,      setChatMessages]      = useState<ChatMessage[]>([]);
  const { handleLoadMoreMarket, handleMarketSearch, loadMarket, marketError, marketHasMore, marketLoading, marketLoadingMore, marketSearchQuery, marketSearchResults, marketSearching, rawResults, selectedMarket, selectedSourceMarket, setMarketError, setMarketHasMore, setMarketLoading, setRawResults } = useMarketData({ auth });
  // Ref: debounce timer for the combined session re-POST (prevents burst during initial load)
  const sessionRePostTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { appBodyRef, leftWidth, rightWidth, startPanelDrag } = usePanelLayout();


  // v1.2.0 — Industry settings (edited on the One-Time Setup page)
  const [industrySettings, setIndustrySettings] = useState<IndustrySettings | null>(null);
  // Which part of One-Time Setup to scroll to when it opens (e.g. the haulage notice links straight to it)
  const [settingsFocus,    setSettingsFocus]    = useState<SetupSection | null>(null);
  const [useModes, setUseMode] = useUseModes();
  const openSetup = (section?: SetupSection) => {
    setSettingsFocus(section ?? null);
    setActiveTab('setup');
    setDrawerOpen(false);
  };
  // Bumped on every settings save (system/structure/rigs/tax) so useTrueCost's
  // effect re-fires — /api/true-cost reads rig_ids etc. fresh from the DB per
  // request, but none of useTrueCost's other params change on a rig pick alone,
  // so without this the True Profit panel would keep showing stale numbers
  // (computed under the OLD rig selection) until something unrelated happened
  // to trigger a refetch (switching items, changing runs, ...).
  const [settingsVersion,  setSettingsVersion]  = useState(0);
  const [sessionVersion,   setSessionVersion]   = useState(0);   // your stock and blueprints reached the server

  // v1.5 — Multi-character: view isolation + fee character selection
  // viewCharacterId: null = combined view; a characterId = isolated single-char view
  // feeCharacterId:  null = use primary character's token for fee/true-cost calls
  const [viewCharacterId,  setViewCharacterId]  = useState<number | null>(null);
  // "+ Add Character" triggers a full EVE SSO page redirect, which unmounts the
  // whole app — plain useState would always come back closed, forcing the user
  // to reopen Manage Characters before adding each alt (reported as "the box
  // closes after every add" with 20+ characters). Persist across that round
  // trip in sessionStorage instead; the modal now only closes when the user
  // explicitly clicks away/×.
  const [charModalOpen,    setCharModalOpen]    = useState(
    () => sessionStorage.getItem('forge_char_modal_open') === 'true'
  );
  useEffect(() => {
    sessionStorage.setItem('forge_char_modal_open', charModalOpen ? 'true' : 'false');
  }, [charModalOpen]);

  // "Remember my characters" — auto-restore, no confirmation click required.
  // Originally this gated behind a "Welcome back, pick which to reload" popup,
  // but with a large roster that's still a manual step every single login —
  // reported directly ("I don't want to be adding 20 characters each
  // session"). The user already consented at the toggle: every remembered
  // alt was only ever captured because they personally logged into it via
  // EVE SSO while that toggle was on, so silently reloading it on the next
  // main login isn't a new consent boundary, just skipping a click nobody
  // wanted. Characters flagged needsReauth are skipped (they'd fail anyway)
  // and stay visible/loadable individually from Manage Characters.
  // REMEMBER_PROMPT_SHOWN_KEY (cleared on logout, see useAuth.ts) guards this
  // to fire once per login rather than on every re-render.
  useEffect(() => {
    if (auth.status !== 'authed') return;
    if (!auth.rememberEnabled) return;
    if (auth.rememberedCharacters.length === 0) return;
    if (sessionStorage.getItem(REMEMBER_PROMPT_SHOWN_KEY) === 'true') return;
    sessionStorage.setItem(REMEMBER_PROMPT_SHOWN_KEY, 'true');
    const idsToRestore = auth.rememberedCharacters
      .filter((c) => !c.needsReauth)
      .map((c) => c.characterId);
    if (idsToRestore.length > 0) {
      auth.restoreRememberedCharacters(idsToRestore)
        .catch((e: unknown) => console.warn('Remembered-character restore failed:', e));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.status, auth.rememberEnabled, auth.rememberedCharacters]);

  const [feeCharacterId,  setFeeCharacterId]  = useState<number | null>(null);
  const [buildRuns,       setBuildRuns]       = useState(1);
  // The panel's implant and decryptor picks are shared with every page (usePanelChoices). null = plugged-in implants.
  const { implants: selectedImplants, decryptor: inventionDecryptorType } = usePanelChoices();
  const setSelectedImplants = useCallback((implants: number[] | null) => setPanelChoices({ implants }), []);
  const buildChoices = useBuildChoices();   // per-component "I build this" ticks (this browser only)
  // v1.35.0 — invention decryptor
  const setInventionDecryptorType = useCallback((decryptor: string | null) => setPanelChoices({ decryptor }), []);

  // Inter-Hub Arb — the full row of the last item clicked from the inter-hub tab.
  // Non-null → RightSidebar renders the trade view instead of the manufacturing view.
  const [interHubContext,          setInterHubContext]          = useState<InterHubArbRow | null>(null);
  const [haulResult,              setHaulResult]               = useState<{ key: string; data: InterHubHaulResult | null } | null>(null);
  const [interHubHaulConfigOpen,   setInterHubHaulConfigOpen]   = useState(false);
  const [interHubHaulRefreshKey,   setInterHubHaulRefreshKey]   = useState(0);

  const { activeAltCharacters, allActiveJobs, allBlueprints, allBlueprintsRaw, allRawAssets, bestSkillsArray, bpMetadataApp, combinedAssets, haulCharacters, primaryInScope, safetyBlueprintCount } = useCharacterAggregates({ auth, viewCharacterId });

  // Total wallet across in-scope characters
  const totalWalletISK = useMemo(() =>
    (primaryInScope ? (auth.character?.walletISK ?? 0) : 0) +
    activeAltCharacters.reduce((s, a) => s + a.walletISK, 0),
    [primaryInScope, auth.character, activeAltCharacters]
  );

  /**
   * Stable version key for the combined session data.
   * Covers skill level VALUES (not just count) so the re-POST fires when a skill
   * trains up mid-session, even if the total number of skills stays the same.
   * Using a string key avoids including large arrays in the effect dependency.
   */
  const combinedDataVersion = useMemo(() => {
    const skillHash = bestSkillsArray.reduce((acc, s) => acc + s.active_skill_level, 0)
      // the main's OWN levels are posted too (fees use them), so a change there must re-post as well
      + 1000 * auth.skills.reduce((acc, s) => acc + s.active_skill_level, 0);
    // Include sorted alt IDs so adding/removing a zero-asset alt (same counts) still
    // triggers a re-POST to keep the server session in sync.
    const altIds    = activeAltCharacters.map((a) => a.characterId).sort().join(',');
    return `${allBlueprints.length}:${combinedAssets.length}:${bestSkillsArray.length}:${skillHash}:${altIds}`;
  }, [allBlueprints, combinedAssets, bestSkillsArray, activeAltCharacters, auth.skills]);

  const { canBuildNowMap } = useCanBuildNow({ allBlueprints, combinedAssets, selectedSourceMarket, totalWalletISK });

  // Resolve names for any asset/blueprint type_ids missing from the DB-sourced name map.
  // Runs once after both the character data and the name map have fully loaded.
  useEffect(() => {
    if (auth.status !== 'authed' || itemNamesLoading) return;
    const unknown = new Set<number>();
    allRawAssets.forEach(a => { if (!itemNames.has(a.type_id)) unknown.add(a.type_id); });   // includes Asset Safety items (shown in the Assets tab)
    allBlueprintsRaw.forEach(bp => { if (!itemNames.has(bp.type_id)) unknown.add(bp.type_id); });
    if (unknown.size > 0) void resolveUnknown([...unknown]); // handles its own errors
  // resolveUnknown changes identity when names changes, so omit it to avoid infinite loop;
  // the auth.status + itemNamesLoading gate ensures this only runs once per login.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.status, itemNamesLoading, allRawAssets, allBlueprintsRaw]);

  const { blueprintOwnerMap, piCharacters, queueCharacters } = useCharacterTabData({ auth, viewCharacterId });

  // Token to use for fee-rate and true-cost calls (primary or selected alt)
  const feeToken = useMemo(() => {
    if (!feeCharacterId) return auth.token;
    return auth.altCharacters.find((a) => a.characterId === feeCharacterId)?.token ?? auth.token;
  }, [feeCharacterId, auth.token, auth.altCharacters]);
  useEffect(() => { setPanelChoices({ token: feeCharacterId ? feeToken : null }); }, [feeCharacterId, feeToken]);

  // Name of the character whose fees are being used (for the selector label)
  const feeCharacterName = useMemo(() => {
    if (!feeCharacterId) return auth.character?.name ?? 'Primary';
    return auth.altCharacters.find((a) => a.characterId === feeCharacterId)?.name ?? 'Primary';
  }, [feeCharacterId, auth.character, auth.altCharacters]);

  // v1.13.2 — Corp access is checked against the CURRENTLY-SELECTED character's
  // token (the view chip in the sidebar), so a Director alt is recognised and a
  // non-Director selection is denied. "All" view (null) falls back to the primary.
  const corpToken = useMemo(() => {
    if (viewCharacterId == null || viewCharacterId === auth.character?.characterId) return auth.token;
    return auth.altCharacters.find((a) => a.characterId === viewCharacterId)?.token ?? auth.token;
  }, [viewCharacterId, auth.token, auth.character, auth.altCharacters]);

  // v1.4.0 — Corp feature: director-role access (no PIN). Re-checks when the
  // selected character (corpToken) changes.
  const {
    corpStatus,
    accessStatus: corpAccessStatus,
    loading:      corpDataLoading,
  } = useCorpData(
    corpToken,
    activeTab === 'corp' && auth.status === 'authed',
  );

  const { state: pushState, enable: pushEnable, disable: pushDisable, syncJobs } = usePushNotifications(
    auth.status === 'authed' ? auth.token : null
  );

  const discord = useDiscordNotifications(auth.status === 'authed' ? auth.token : null);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const jobAlertsOn = pushState === 'granted' || discord.enabled;

  useEffect(() => {
    if (!jobAlertsOn) return;
    const jobs = allActiveJobs
      .filter(j => !j.done && j.endDate && (j.status ?? 'active') === 'active')   // a paused job has no real end time
      .map(j => ({ key: `${j.typeId}:${j.endDate}`, productName: j.name, endDate: j.endDate! }));
    if (jobs.length) void syncJobs(jobs);
  }, [allActiveJobs, jobAlertsOn, syncJobs]);

  // Derive marketItems from rawResults (paginated list) or marketSearchResults (search).
  // When feeRates are loaded, profit/margin/ISK-hr are recalculated with the same
  // formula as True Profit so both panels show consistent figures.
  // Uses allBlueprints so owned status reflects all in-scope characters.
  const estimatedItems = useMemo<MarketItem[]>(() => {
    const source = marketSearchResults ?? rawResults;
    if (!source.length) return [];
    return mapToMarketItems(source, allBlueprints, canBuildNowMap);
  }, [rawResults, marketSearchResults, allBlueprints, canBuildNowMap]);
  // Rows you own a blueprint for are then recalculated with its ME/TE and your skills.
  const marketItems = useYourFigures(estimatedItems, auth.token, selectedMarket.id, selectedSourceMarket.id, settingsVersion);

  // Clear inter-hub context whenever the user navigates away from the arb tab (adjusted while rendering).
  const [tabSeen, setTabSeen] = useState(activeTab);
  if (tabSeen !== activeTab) {
    setTabSeen(activeTab);
    if (activeTab !== 'interhub') setInterHubContext(null);
  }

  // Fetch haul cost per unit whenever an inter-hub item is selected.
  // The answer is stored with the request it belongs to; data/loading are derived from it (data is dropped when
  // the context goes away, and kept while the same selection refreshes).
  const haulKey = interHubContext && auth.token
    ? `${interHubContext.product_id}|${interHubContext.buy_region_id}|${interHubContext.sell_region_id}|${interHubContext.buy_at}|${auth.token}|${interHubHaulRefreshKey}`
    : null;
  const interHubHaulData: InterHubHaulResult | null = haulKey !== null ? haulResult?.data ?? null : null;
  const interHubHaulLoading = haulKey !== null && haulResult?.key !== haulKey;
  useEffect(() => {
    if (!interHubContext || !auth.token || haulKey === null) return;
    let cancelled = false;
    const { product_id, buy_region_id, sell_region_id, buy_at } = interHubContext;
    fetch(
      `/api/inter-hub-haul?typeId=${product_id}&buyHub=${buy_region_id}&sellHub=${sell_region_id}&collateral=${buy_at}`,
      { headers: { Authorization: `Bearer ${auth.token}` } }
    )
      .then(r => r.json())
      .then((data: InterHubHaulResult) => { if (!cancelled) setHaulResult({ key: haulKey, data }); })
      .catch(() => { if (!cancelled) setHaulResult({ key: haulKey, data: null }); });
    return () => { cancelled = true; };
  }, [interHubContext, auth.token, haulKey]);


  const {
    detail: apiDetail,
    loading: detailLoading,
    error: detailError,
  } = useItemDetail(
    selectedTypeId, combinedAssets, allBlueprints, auth.token,
    selectedMarket.id,        // sell hub — drives "Current Market" price box
    selectedSourceMarket.id,  // source hub — drives material unit costs in build analysis
    auth.skills,              // your own skills — the item page's invention chance
  );

  const bpProducts = useMemo(
    () => blueprintProducts(allBlueprints, bpMetadataApp, itemNames), [allBlueprints, bpMetadataApp, itemNames]);

  // v1.2.0 — Resolve the character's best blueprint ME/TE for the selected product.
  //
  // BPO is preferred over any BPC when both exist.
  // v1.5: search allBlueprints so alts' blueprints are included in ME/TE resolution
  const { selectedBlueprintME, selectedBlueprintTE, selectedBp } = useMemo(() => {
    if (!selectedTypeId || !allBlueprints.length) {
      return { selectedBlueprintME: 0, selectedBlueprintTE: 0, selectedBp: null };
    }

    let best: EsiBlueprint | null = null;
    for (const bp of allBlueprints) {
      if (bpProducts.get(bp.type_id) !== selectedTypeId) continue;
      // Same choice as the Market Opportunities row
      if (betterBlueprint(bp, best)) best = bp;
    }
    return {
      selectedBlueprintME: best?.material_efficiency ?? 0,
      selectedBlueprintTE: best?.time_efficiency     ?? 0,
      selectedBp: best,
    };
  }, [selectedTypeId, allBlueprints, bpProducts]);

  // v1.2.0 — True Profit calculation via /api/true-cost (local ESI calc, no external API)
  // v1.5: feeToken switches to whichever character the user selects for fee calculations
  const {
    data:    trueCostData,
    loading: trueCostLoading,
    error:   trueCostError,
  } = useTrueCost(
    selectedTypeId,
    selectedMarket.id,        // sell hub
    selectedSourceMarket.id,  // source hub — determines material purchase prices
    selectedBlueprintME,
    selectedBlueprintTE,
    feeToken,
    buildRuns,
    selectedImplants,
    inventionDecryptorType,
    settingsVersion,
    buildChoices.ids,
  );

  // Listen for 401 events fired by apiGet/apiPost — show expiry message on login screen
  useEffect(() => {
    const handleExpiry = () => setSessionExpired(true);
    window.addEventListener('forge:session-expired', handleExpiry);
    return () => window.removeEventListener('forge:session-expired', handleExpiry);
  }, []);

  // Reset expiry flag once the user successfully logs in again (adjusted while rendering)
  if (auth.status === 'authed' && sessionExpired) setSessionExpired(false);
  useEffect(() => {
    if (auth.status === 'authed') localStorage.setItem('forge_ever_authed', '1');
  }, [auth.status]);

  // v1.2.0 — Load saved industry settings on login
  useEffect(() => {
    if (auth.status !== 'authed' || !auth.token) return;
    apiGet<IndustrySettings>('/api/industry-settings', auth.token)
      .then(setIndustrySettings)
      .catch(() => { /* non-fatal — settings remain null */ });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.status]);

  // v1.5 — Re-POST combined session to server whenever the in-scope character set changes.
  // This keeps /api/top-profitable-by-skills skill-filtering and have/needed checks
  // up-to-date with the current combined (or isolated) character data — no server changes needed.
  //
  // Debounced by 1.5 s: during initial login every alt that finishes loading changes
  // combinedDataVersion, which without debouncing fires one POST per alt in rapid
  // succession and exhausts the server rate limit before the market call gets through.
  // The debounce collapses the entire burst into a single POST once loading settles.
  useEffect(() => {
    if (auth.status !== 'authed' || !auth.token) return;

    if (sessionRePostTimerRef.current) clearTimeout(sessionRePostTimerRef.current);
    sessionRePostTimerRef.current = setTimeout(() => {
      apiPost('/api/session-data', {
        assets:    combinedAssets,
        blueprints: allBlueprints,
        prices:    {},
        wallet:    auth.character?.walletISK ?? 0,
        jobs:      allActiveJobs,
        skills:    bestSkillsArray,          // best level of each skill across all loaded characters (build filters)
        own_skills: auth.skills,             // THIS character's own levels — fees and build time use these
        standings: auth.hasStandingsScope ? auth.primaryStandings : null,
      }, auth.token ?? undefined).then(() => setSessionVersion((v) => v + 1)).catch(() => { /* non-fatal */ });
    }, 1500);

    return () => {
      if (sessionRePostTimerRef.current) clearTimeout(sessionRePostTimerRef.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.status, auth.token, combinedDataVersion, auth.dataVersion]);   // a refresh can change amounts, not counts

  // Relay token to localStorage so the standalone trading window can read it.
  useEffect(() => {
    if (auth.status === 'authed' && auth.token) {
      localStorage.setItem('forge_trading_token', auth.token);
    } else if (auth.status === 'idle') {
      localStorage.removeItem('forge_trading_token');
    }
  }, [auth.status, auth.token]);

  useEffect(() => {
    if (auth.status !== 'authed') return;

    setMarketLoading(true);
    // Use skills-filtered endpoint; pass both hubs so the table reflects the user's
    // persisted source/sell combination from the first load.
    apiGet<TopProfitableResponse>(
      `/api/top-profitable-by-skills?limit=50&regionId=${selectedMarket.id}&sourceRegionId=${selectedSourceMarket.id}`,
      auth.token ?? ''
    )
      .then((data) => {
        setRawResults(data.results);
        setMarketHasMore(data.meta.hasMore ?? data.results.length >= 50);

        const lastComputed = data.meta.lastComputed
          ? new Date(data.meta.lastComputed).toLocaleTimeString()
          : 'recently';

        // Only set welcome message if no history loaded yet
        setChatMessages((prev) => prev.length === 0 ? [{
          role:    'assistant',
          content: `${auth.character?.name}, your data is ready.\n\n` +
                   `Wallet: **${((auth.character?.walletISK ?? 0) / 1e9).toFixed(2)}B ISK** · ` +
                   `${auth.character?.activeJobCount ?? 0} active jobs · ` +
                   `${data.results.length} profitable opportunities loaded ` +
                   `(updated ${lastComputed}).\n\n` +
                   `Ask me what's most profitable to build right now, or ask about any specific item or blueprint.`,
        }] : prev);
      })
      .catch((e: Error) => setMarketError(e.message))
      .finally(() => {
        setMarketLoading(false);
        // Auto-open the chat panel after every login once data is ready
        setChatOpen(true);
        setChatAutoOpened(true);
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.status]);

  // ── Ticker ────────────────────────────────────────────────────────────────
  // The ticker's "Free slots" pin is MANUFACTURING slots (a reaction slot can't run a manufacturing job)
  const totalFreeSlots = useMemo(() =>
    queueCharacters.reduce((sum, c) => sum + c.mfgFreeSlots, 0),
  [queueCharacters]);

  const ticker = useTickerPins({
    token:       auth.token,
    characterId: auth.character?.characterId ?? null,
    walletISK:   totalWalletISK,
    activeJobs:  allActiveJobs,
    freeSlots:   totalFreeSlots,
    itemNames,
  });

  const selectedDetail: ItemDetail | null = (() => {
    if (!selectedTypeId) return null;
    const raw = rawResults.find((r) => r.product_id === selectedTypeId);
    if (!raw) return null;
    const mi = marketItems.find((m) => m.typeId === selectedTypeId);
    return toItemDetail(raw, mi?.owned ?? '—');
  })();

  // v1.20 — liquidity signal for the selected item, fed to the True Profit panel.
  // Prefer the mapped MarketItem (covers drill-down items not in rawResults).
  const selectedItem = selectedTypeId
    ? marketItems.find((m) => m.typeId === selectedTypeId) ?? null
    : null;
  const selectedVolume       = selectedItem?.avgDailyVolume ?? null;
  const selectedLiquidityRisk = selectedItem?.liquidityRisk ?? null;
  const selectedVolumeSource  = selectedItem?.volumeSource ?? null;


  const handleToggleChat = () => {
    setChatOpen((p) => !p);
    setChatAutoOpened(false);
  };

  const handleItemSelect = useCallback((typeId: number) => {
    setSelectedTypeId((prev) => {
      if (prev === typeId) {
        setDetailOpen(false);
        setSelectedName('');
        return null;
      }
      setDetailOpen(true);
      return typeId;
    });
  }, []);

  const handleSelectItem = useCallback((typeId: number, name: string) => {
    // Push the currently displayed item onto the back-stack before navigating
    setSelectedTypeId((prev) => {
      if (prev !== null && prev !== typeId) {
        setSelectedName((prevName) => {
          setPanelHistory((h) => [...h, { typeId: prev, name: prevName }]);
          return name;
        });
      } else {
        setSelectedName(name);
      }
      return typeId;
    });
    setDetailOpen(true);
  }, []);

  const handleSelectArbItem = useCallback((typeId: number, name: string, row: InterHubArbRow) => {
    setInterHubContext(row);
    handleSelectItem(typeId, name);
  }, [handleSelectItem]);

  const handlePanelBack = useCallback(() => {
    setPanelHistory((h) => {
      if (h.length === 0) return h;
      const prev = h[h.length - 1];
      setSelectedTypeId(prev.typeId);
      setSelectedName(prev.name);
      return h.slice(0, -1);
    });
  }, []);

  const handleCloseDetail = useCallback(() => {
    setSelectedTypeId(null);
    setSelectedName('');
    setDetailOpen(false);
    setPanelHistory([]);   // clear back-stack on explicit close
  }, []);

  // Escape = clicking the dimmed backdrop: closes the mobile drawer, or the detail panel while the tablet
  // overlay is showing. Modals and menus handle their own Escape, so do nothing while one is open.
  const detailOverlayRef = useRef<HTMLDivElement>(null);
  useEscapeKey(() => {
    if (document.querySelector('[aria-modal="true"], [role="menu"]')) return;
    if (drawerOpen) { setDrawerOpen(false); return; }
    const overlay = detailOverlayRef.current;
    if (overlay && getComputedStyle(overlay).display !== 'none') handleCloseDetail();
  }, drawerOpen || detailOpen);

  const { thinking, handleSendMessage, handleClearHistory } = useChatActions({
    auth, chatMessages, setChatMessages, setChatOpen, corpToken, selectedTypeId, selectedName, selectedBp, buildIds: buildChoices.ids,
  });

  if (auth.status === 'idle' || auth.status === 'error') {
    const everAuthed = !!localStorage.getItem('forge_ever_authed');

    // Returning users who explicitly logged out or expired: go straight to login screen
    if (everAuthed) {
      return (
        <div className="app" data-theme={theme} style={{ alignItems: 'center', justifyContent: 'center' }}>
          <LoginScreen onLogin={auth.login} error={auth.error ?? auth.rememberError} sessionExpired={sessionExpired} />
        </div>
      );
    }

    // First-time visitors: show the Guide as the landing page with a login CTA
    return (
      <div className="app" data-theme={theme} style={{ flexDirection: 'column', overflowY: 'auto' }}>
        <div style={{
          background: 'var(--color-bg-secondary)',
          borderBottom: '1px solid var(--color-border)',
          padding: '16px 28px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          flexShrink: 0,
        }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--color-accent)', letterSpacing: 2, textTransform: 'uppercase' }}>
              FORGE
            </div>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 2 }}>
              EVE Online Manufacturing Intelligence
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
            {auth.error && (
              <div style={{ fontSize: 11, color: 'var(--color-warn)', textAlign: 'right' }}>
                {auth.error}
              </div>
            )}
            <button
              type="button"
              className="login-btn"
              onClick={auth.login}
              style={{ fontSize: 13, padding: '8px 20px', whiteSpace: 'nowrap' }}
            >
              Link EVE Character →
            </button>
          </div>
        </div>
        <div style={{ flex: 1, overflowY: 'auto' }}>
          <HelpTab />
        </div>
      </div>
    );
  }

  if (auth.status === 'exchanging' || auth.status === 'loading') {
    return (
      <div className="app" data-theme={theme} style={{ alignItems: 'center', justifyContent: 'center' }}>
        <LoadingScreen step={auth.loadStep} log={auth.dataLog} />
      </div>
    );
  }

  const character = auth.character!;

  const tickerCtx = {
    addPin:    ticker.addPin,
    removePin: ticker.removePin,
    isPinned:  ticker.isPinned,
    pins:      ticker.displayPins, // active group's pins — what ⊕ buttons check
  };

  return (
    <TickerContext.Provider value={tickerCtx}>
    <MakeBuyProvider
      active={!!useModes[activeTab] && (activeTab === 'market' || activeTab === 'blueprints')}
      token={auth.token}
      regionId={selectedMarket.id}
      materialRegionId={selectedSourceMarket.id}
      settingsVersion={settingsVersion}
    >
    <div className="app" data-theme={theme}>
      <Header
        character={character}
        chatOpen={chatOpen}
        theme={theme}
        font={font}
        mfgSystemName={industrySettings?.system_name ?? null}
        onToggleChat={handleToggleChat}
        onMenuToggle={() => setDrawerOpen((o) => !o)}
        onThemeChange={setTheme}
        onFontChange={setFont}
        fontSize={fontSize}
        onFontSizeChange={setFontSize}
        onLogout={auth.logout}
        onOpenSettings={() => openSetup()}
        onRefresh={auth.refreshData}
      />

      {/* Re-auth banner: shown if standings scope not yet granted */}
      {auth.rememberError && (
        <div className="reauth-banner" role="alert">{auth.rememberError}</div>
      )}
      {!auth.hasStandingsScope && (
        <div className="reauth-banner" role="alert">
          FORGE needs one additional permission for accurate broker fees.
          Please{' '}
          <button type="button" onClick={auth.logout}>
            log out and back in
          </button>
          {' '}to grant it. (Broker fee will use skill levels only until then.)
        </div>
      )}

      <div
        className="app-body"
        ref={appBodyRef}
        style={{
          '--left-panel-w':  `${leftWidth}px`,
          '--right-panel-w': detailOpen ? `${rightWidth}px` : '0px',
          // v1.33.1 — matches TickerBar's own dual-row condition (dualRow AND 2+ groups)
          // so content never renders behind the taller dual-row ticker bar.
          paddingBottom: (ticker.dualRow && ticker.groupOps.groups.length >= 2) ? '68px' : '38px',
        } as React.CSSProperties}
        role="presentation" // click-outside closes the auto-opened chat; the chat has its own close button
        onClick={(e) => {
          if (!chatAutoOpened) return;
          if (!(e.target as HTMLElement).closest('.chat-panel')) {
            setChatOpen(false);
            setChatAutoOpened(false);
          }
        }}
      >
        {/* Mobile drawer backdrop */}
        {drawerOpen && (
          <div
            className="sidebar-overlay"
            role="presentation"
            onClick={() => setDrawerOpen(false)}
            style={{ display: 'block' }}
          />
        )}

        <LeftSidebar
          character={character}
          blueprints={allBlueprints}
          activeTab={activeTab}
          onTabChange={(tab) => {
            setComponentFocus(null);
            setActiveTab(tab);
            setDrawerOpen(false);
          }}
          drawerOpen={drawerOpen}
          onQuickPrompt={handleSendMessage}
          altCharacters={auth.altCharacters}
          onRemoveCharacter={auth.removeCharacter}
          onManageCharacters={() => setCharModalOpen(true)}
          viewCharacterId={viewCharacterId}
          onViewChange={setViewCharacterId}
          totalWalletISK={totalWalletISK}
          pushState={pushState}
          onPushEnable={pushEnable}
          onPushDisable={pushDisable}
          discordAvailable={discord.available}
          discordEnabled={discord.enabled}
          onOpenNotifications={() => setNotifyOpen(true)}
        />

        {notifyOpen && (
          <JobNotificationsModal
            pushState={pushState}
            onPushEnable={pushEnable}
            onPushDisable={pushDisable}
            discord={discord}
            onClose={() => { discord.clearMessages(); setNotifyOpen(false); }}
          />
        )}

        {charModalOpen && (
          <CharacterManagementModal
            character={character}
            altCharacters={auth.altCharacters}
            addingAlt={auth.addingAlt}
            onAddCharacter={auth.addCharacter}
            onRemoveCharacter={(id) => {
              auth.removeCharacter(id);
              if (viewCharacterId === id) setViewCharacterId(null);
            }}
            onMakePrimary={auth.makePrimary}
            onClose={() => setCharModalOpen(false)}
            rememberEnabled={auth.rememberEnabled}
            rememberConfigured={auth.rememberConfigured}
            rememberedCharacters={auth.rememberedCharacters}
            rememberUnknown={auth.rememberUnknown}
            onSetRemember={auth.setRemember}
            onForgetRemembered={auth.forgetRememberedCharacter}
            onRestoreRemembered={auth.restoreRememberedCharacters}
          />
        )}

        {/* Drag handle: resize left sidebar (desktop only) */}
        <div
          className="resize-handle"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize navigation panel"
          title="Drag to resize"
          onPointerDown={startPanelDrag('left')}
        />

        <MainContent
          activeTab={activeTab}
          onTabChange={(tab) => { setSettingsFocus(null); setComponentFocus(null); setActiveTab(tab); }}
          componentFocus={componentFocus}
          hubBar={
            <HubBar
              activeTab={activeTab}
              sourceMarket={selectedSourceMarket}
              sellMarket={selectedMarket}
              loading={marketLoading}
              canDockKeestar={auth.canDockKeestar}
              mfgSystemName={industrySettings?.system_name ?? null}
              using={!!useModes[activeTab]}
              onUsingChange={(using) => setUseMode(activeTab, using)}
              onSourceChange={market => loadMarket(selectedMarket, market)}
              onSellChange={market => loadMarket(market, selectedSourceMarket)}
              onOpenSetup={() => openSetup()}
            />
          }
          setupPage={
            <OneTimeSetupPage
              focusSection={settingsFocus}
              token={auth.token}
              initial={industrySettings}
              sourceMarket={selectedSourceMarket}
              sellMarket={selectedMarket}
              onSaved={(settings) => {
                setIndustrySettings(settings);
                setSettingsVersion((v) => v + 1);
              }}
              characters={haulCharacters}
            />
          }
          marketItems={marketItems}
          marketLoading={marketLoading}
          marketError={marketError}
          marketSearchQuery={marketSearchQuery}
          marketSearching={marketSearching}
          onMarketSearch={handleMarketSearch}
          blueprints={allBlueprints}
          chain={{ regionId: selectedMarket.id, materialRegionId: selectedSourceMarket.id, token: feeToken, settingsVersion, sessionVersion }}
          assets={combinedAssets}
          rawAssets={allRawAssets}
          safetyBlueprintCount={safetyBlueprintCount}
          activeJobs={allActiveJobs}
          jobAlertsOn={jobAlertsOn}
          onSetUpJobAlerts={() => setNotifyOpen(true)}
          itemNames={itemNames}
          walletISK={totalWalletISK}
          selectedTypeId={selectedTypeId}
          onSelectItem={handleSelectItem}
          onSelectArbItem={handleSelectArbItem}
          regionId={selectedMarket.id}
          materialRegionId={selectedSourceMarket.id}
          settingsVersion={settingsVersion}
          onOpenSettings={openSetup}
          importHaulConfigured={!!industrySettings?.haul_enabled && ((industrySettings.leg1_method ?? 'user_defined') !== 'user_defined'
            || (industrySettings.leg1_haul_rate ?? 0) > 0 || (industrySettings.leg1_isk_per_jump ?? 0) > 0 || (industrySettings.leg1_flat_total ?? 0) > 0)}
          onMarketSelect={handleItemSelect}
          onLoadMoreMarket={handleLoadMoreMarket}
          marketLoadingMore={marketLoadingMore}
          marketHasMore={marketHasMore}
          haulConfigured={!!(industrySettings?.haul_enabled)}
          token={corpToken}
          primaryToken={auth.token}
          lpPoints={auth.character?.lpPoints ?? []}
          piCharacters={piCharacters}
          queueCharacters={queueCharacters}
          corpStatus={corpStatus}
          accessStatus={corpAccessStatus}
          corpDataLoading={corpDataLoading}
          blueprintOwnerMap={blueprintOwnerMap}
          haulConfigOpen={interHubHaulConfigOpen}
          onHaulConfigOpen={() => setInterHubHaulConfigOpen(true)}
          onHaulConfigClose={() => setInterHubHaulConfigOpen(false)}
          interHubToken={auth.token ?? undefined}
          interHubCharacters={haulCharacters}
          researchSkills={auth.skills}
          onInterHubHaulSaved={() => setInterHubHaulRefreshKey(k => k + 1)}
          canDockKeestar={auth.canDockKeestar}
          bpMetadataProp={bpMetadataApp}
        />

        {/* Drag handle: resize the info panel — only when it's open (desktop only) */}
        {detailOpen && (
          <div
            className="resize-handle"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize information panel"
            title="Drag to resize"
            onPointerDown={startPanelDrag('right')}
          />
        )}

        {/* Tablet overlay (dims background when detail panel is open) */}
        <div
          ref={detailOverlayRef}
          className={`sidebar-overlay${detailOpen ? ' detail-open' : ''}`}
          role="presentation"
          onClick={handleCloseDetail}
        />

        <RightSidebar
          chain={{ regionId: selectedMarket.id, materialRegionId: selectedSourceMarket.id, token: feeToken, settingsVersion, sessionVersion }}
          refiningSlot={<RefiningPanel typeId={selectedTypeId} token={auth.token} onOpenSetup={() => openSetup('refining')} />}
          bpMetadata={bpMetadataApp}
          selectedTypeId={selectedTypeId}
          selectedName={selectedName}
          fallbackDetail={selectedDetail}
          apiDetail={apiDetail}
          detailLoading={detailLoading}
          detailError={detailError}
          detailOpen={detailOpen}
          blueprints={allBlueprints}
          itemNames={itemNames}
          selectedMarket={selectedMarket}
          trueCostData={trueCostData}
          trueCostLoading={trueCostLoading}
          trueCostError={trueCostError}
          onClose={handleCloseDetail}
          onOpenSettings={openSetup}
          onSelectItem={handleSelectItem}
          onBack={handlePanelBack}
          canGoBack={panelHistory.length > 0}
          altCharacters={auth.altCharacters}
          primaryCharacterName={auth.character?.name ?? ''}
          feeCharacterId={feeCharacterId}
          feeCharacterName={feeCharacterName}
          onFeeCharacterChange={setFeeCharacterId}
          buildRuns={buildRuns}
          onBuildRunsChange={setBuildRuns}
          selectedVolume={selectedVolume}
          selectedLiquidityRisk={selectedLiquidityRisk}
          selectedVolumeSource={selectedVolumeSource}
          activeImplants={auth.implants}
          jumpClones={auth.jumpClones}
          selectedImplants={selectedImplants}
          onImplantsChange={setSelectedImplants}
          materialRegionId={selectedSourceMarket.id}
          materialMarketName={selectedSourceMarket.name}
          walletISK={totalWalletISK}
          inventionDecryptorType={inventionDecryptorType}
          onInventionDecryptorChange={setInventionDecryptorType}
          interHubContext={interHubContext}
          interHubHaulData={interHubHaulData}
          interHubHaulLoading={interHubHaulLoading}
          onConfigureInterHubHaul={() => setInterHubHaulConfigOpen(true)}
        />

        <ChatPanel
          open={chatOpen}
          messages={chatMessages}
          thinking={thinking}
          quickPrompts={QUICK_PROMPTS}
          onSend={handleSendMessage}
          onItemSelect={handleItemSelect}
          onClearHistory={handleClearHistory}
        />
      </div>

      <TickerBar
        mode="main"
        displayPins={ticker.displayPins}
        allPins={ticker.pins}
        slots={ticker.slots}
        payload={ticker.broadcastPayload}
        groupOps={ticker.groupOps}
        dualRow={ticker.dualRow}
        onRemovePin={ticker.removePin}
        onReorder={ticker.reorderPins}
        onToggleDualRow={ticker.toggleDualRow}
      />

    </div>

    {showTickerIntro && <TickerIntro onClose={() => setShowTickerIntro(false)} />}

    </MakeBuyProvider>
    </TickerContext.Provider>
  );
};

// Standalone/popout checks must live outside AppShell to avoid
// calling hooks conditionally (Rules of Hooks).
const App: FC = () => {
  const params = new URLSearchParams(window.location.search);
  const isStandalone = params.get('standalone') === '1' && window.location.pathname === '/trading';
  const isTicker     = params.get('ticker') === '1';
  if (isStandalone) return <TradingStandalone />;
  if (isTicker)     return <TickerBar mode="popout" />;
  return <AppShell />;
};

export default App;
