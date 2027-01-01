import type { MaterialSupply } from '../utils/hubSupply';
/**
 * FORGE v1.0 — Shared TypeScript interfaces
 *
 * Central type definitions for all data shapes flowing through the app.
 * Split into four sections:
 *   1. UI types   — consumed by React components
 *   2. ESI types  — raw responses from EVE Swagger Interface
 *   3. API types  — responses from the FORGE backend endpoints
 *   4. Auth types — authentication state machine
 */

// ══════════════════════════════════════════════════════════════════════════
// 1. UI TYPES
// ══════════════════════════════════════════════════════════════════════════

export type OwnedStatus = 'BPO' | 'BPC' | '—';

export interface Market {
  id: number;
  name: string;
  region: string;
  type: 'hisec' | 'nullsec';
}

export interface MarketItem {
  rank: number;
  typeId: number;
  name: string;
  category: string;
  profitPerRun: number;
  margin: number;
  iskPerHour: number;
  buildTime: string;
  /** Numeric minutes — used for column sorting */
  buildTimeMinutes: number;
  owned: OwnedStatus;
  canBuild: boolean;
  /** 'jita' | 'jita_fallback' (the hub lists none, so Jita's price) | 'history_30d' | 'no_data' | region string — price source for sell price */
  priceSource?: string | null;
  /** 30-day average price when sell orders are absent (display reference only) */
  avg30dPrice?: number | null;
  /** v1.20 — mean daily units traded on the market (from ESI 30-day history). Liquidity signal. */
  avgDailyVolume?: number | null;
  /** Where avgDailyVolume came from: 'hub' = this hub's own trading; 'jita' = no data for this hub, Jita's volume shown */
  volumeSource?: 'hub' | 'jita' | null;
  /** v1.20 — liquidity classification from the precompute: 'low_volume' | 'contract_only' | 'extreme_margin' | 'no_buy_orders' | 'suspicious_spread' | null (liquid) */
  liquidityRisk?: string | null;
  /** The blueprint you own for this item (an original if you have one, else your best copy) */
  blueprintId?: number;
  /** The list's own blueprint for this item (owned or not): its components' blueprints you own still count */
  listBlueprintId?: number;
  /** The estimate's material cost and build time, which your figures are scaled from */
  matCost?: number;
  buildSeconds?: number;
  bpMe?: number;
  bpTe?: number;
  /** True once profit, margin, ISK/hr and build time are worked out from that blueprint and your skills */
  yourFigures?: boolean;
  /** Whether profit, margin and ISK/hr are the panel's net figures yet */
  figureState?: 'pending' | 'unpriced' | 'net';
  /** Names of the components your "I build this" ticks build in this row's figures (empty/absent = everything bought) */
  builtComponents?: string[];
  /** v1.7 — haul cost for 1 finished unit (goods-out leg) */
  haulCostPerUnit?: number;
  /** v1.7 — effective ISK/m³ for the goods-out leg */
  haulIskPerM3?: number;
  /** v1.7 — packaged volume of the product in m³ */
  haulVolumeM3?: number;
}

export interface Material {
  typeId: number;
  name: string;
  quantity: string;
}

export interface ItemDetail {
  typeId: number;
  name: string;
  category: string;
  owned: OwnedStatus;
  profitPerRun: number;
  margin: number;
  iskPerHour: number;
  buildTime: string;
  sellPrice: number;
  matCost: number;
  materials: Material[];
}

export type ChatRole = 'user' | 'assistant';

/**
 * A single message in the AI advisor conversation.
 * content may contain [[Name|typeId]] tokens parsed by ChatPanel.
 * id and timestamp are optional for backward compatibility.
 */
export interface ChatMessage {
  role: ChatRole;
  content: string;
  id?: string;
  timestamp?: Date;
}

export type TabId = 'market' | 'blueprints';
export type SortField = 'rank' | 'profitPerRun' | 'margin' | 'iskPerHour' | 'buildTimeMinutes' | 'avgDailyVolume';
export type SortDirection = 'asc' | 'desc';

export interface ActiveJob {
  name: string;
  typeId: number;       // product type_id — used to open the detail panel on click
  quantity: number;
  remaining: string;
  done: boolean;
  /** ESI activity_id: 1=Mfg, 3=TE Research, 4=ME Research, 5=Copy, 7=Rev.Eng, 8=Invention, 9 (or 11)=Reactions */
  activityId?: number;
  /** ESI status: 'active', 'paused' (structure offline) or 'ready' (finished, not delivered) — all hold a slot */
  status?: string;
  /** Raw ISO end_date from ESI — used by TickerBar for live countdown */
  endDate?: string;
  /** ESI facility_id: the station/structure the job runs in (> 2^31 for player structures) */
  facilityId?: number;
  /** Blueprint type_id the job was installed from */
  blueprintTypeId?: number;
  /** Install cost CCP actually charged (job fee + facility tax), ISK */
  cost?: number;
}

/** v1.32.0 — Jump clone with its installed implants (from ESI /characters/{id}/clones/) */
export interface JumpClone {
  jumpCloneId: number;
  locationId:  number;
  locationType: string;
  implants:    number[];
}

// ── Ticker pin system ─────────────────────────────────────────────────────────

export interface TickerGroup {
  id: string;
  name: string;
  color: string; // hex accent for the group label
}

export type TickerPinType =
  | 'price_sell'       // item sell price at hub
  | 'price_buy'        // item buy price at hub
  | 'price_spread'     // sell/buy spread % at hub
  | 'mfg_profit'       // manufacturing profit/run at hub
  | 'mfg_margin'       // manufacturing margin % at hub
  | 'mfg_isk_hour'     // manufacturing ISK/hr at hub
  | 'mfg_top_hub'      // top manufacturing opportunity at hub (no item needed)
  | 'trade_spread'     // station trading spread for item at hub
  | 'trade_top_hub'    // top station trading opportunity at hub (no item needed)
  | 'wallet'           // character wallet total
  | 'jobs_count'       // active job count
  | 'jobs_next'        // next completing job + countdown
  | 'jobs_free_slots'  // free manufacturing slots
  | 'pi_extractor'     // PI ECU expiry countdown (snapshot — re-pin to update)
  | 'pi_colony_isk';   // PI colony estimated ISK/day (snapshot)

export interface TickerPin {
  id: string;
  type: TickerPinType;
  label: string;          // user-visible name
  groupId: string;        // which layout group this pin belongs to
  regionId?: number;      // for hub-specific pins
  hubName?: string;       // cached hub display name
  typeId?: number;        // for item-specific pins
  itemName?: string;      // cached item name
  baseline?: number;      // value at pin time (for direction arrows)
  baselineDate?: number;  // unix ms when baseline was set (refresh daily)
  expiryTime?: string;    // ISO date — for pi_extractor countdown
  snapshotValue?: number; // stored value at pin time — for pi_colony_isk etc.
  addedAt: number;
  order: number;
}

export interface NewPinConfig {
  type: TickerPinType;
  label?: string;          // auto-generated if omitted
  groupId?: string;        // defaults to active group if omitted
  regionId?: number;
  hubName?: string;
  typeId?: number;
  itemName?: string;
  expiryTime?: string;     // pi_extractor
  snapshotValue?: number;  // pi_colony_isk
}

export type TickerColorClass = 'green' | 'red' | 'amber' | 'cyan' | 'neutral';
export type TickerAnimClass  = 'pulse-slow' | 'flash-fast' | 'glow-once' | 'none';

export interface TickerSlotData {
  pinId: string;
  primaryText: string;
  secondaryText?: string;
  direction: 'up' | 'down' | 'stable' | null;
  changePct: number | null;
  colorClass: TickerColorClass;
  animClass: TickerAnimClass;
  flashKey: number;   // increment on value change to restart one-shot CSS animation
  loading: boolean;
}

export interface TickerBroadcastPayload {
  pins: TickerPin[];
  slots: Record<string, TickerSlotData>;
}

/** Raw LP point balance for one NPC corp, as returned by ESI */
export interface LPPoint {
  corp_id:      number;
  corp_name:    string;
  faction_id:   number | null;
  faction_name: string | null;
  lp:           number;
}

export interface CharacterInfo {
  characterId: number;
  name: string;
  walletISK: number;
  activeJobCount: number;
  blueprintCount: number;
  bpoCount: number;
  activeJobs: ActiveJob[];
  lpPoints: LPPoint[];
}

// ══════════════════════════════════════════════════════════════════════════
// 2. ESI TYPES (raw EVE Swagger Interface responses)
// ══════════════════════════════════════════════════════════════════════════

/** ESI blueprint entry from /characters/{id}/blueprints/ */
export interface EsiBlueprint {
  type_id: number;
  /** -1 means BPO (original); positive integer means BPC runs remaining */
  quantity: number;
  runs: number;
  material_efficiency: number;
  time_efficiency: number;
  location_id: number;
  location_flag: string;
  item_id: number;
  is_singleton: boolean;
}

/** ESI asset entry from /characters/{id}/assets/ */
export interface EsiAsset {
  type_id: number;
  quantity: number;
  location_id: number;
  location_flag: string;
  item_id: number;
  is_singleton: boolean;
  /** ESI sets this on blueprint COPIES (BPCs) — they trade by contract only and have no market price */
  is_blueprint_copy?: boolean;
}

/** ESI industry job from /characters/{id}/industry/jobs/ */
export interface EsiJob {
  job_id: number;
  product_type_id: number;
  blueprint_type_id: number;
  activity_id: number;
  runs: number;
  status: 'active' | 'paused' | 'ready' | 'delivered' | 'cancelled' | 'reverted';
  end_date: string; // ISO 8601
  facility_id: number;
  /** Job install cost (system fee + facility tax) charged by CCP, ISK */
  cost?: number;
}

/** ESI character public info from /characters/{id}/ */
export interface EsiCharacter {
  name: string;
  corporation_id: number;
  security_status: number;
}

// ══════════════════════════════════════════════════════════════════════════
// 3. FORGE BACKEND API TYPES
// ══════════════════════════════════════════════════════════════════════════

/** One row from GET /api/top-profitable */
export interface TopProfitableItem {
  blueprint_id: number;
  product_id: number;
  product_name: string;
  material_cost: number;
  sell_price: number;
  buy_price: number;
  profit: number;
  profit_margin: number;
  isk_per_hour: number;
  /** Build time in seconds */
  build_time: number;
  material_count: number;
  computed_at: string;
  avg_daily_volume: number | null;
  volume_source?: 'hub' | 'jita' | null;
  market_group_id: number | null;
  liquidity_risk: string | null;
  /** 'jita' | 'history_30d' | 'no_data' | 'region_XXXXXXX' — indicates which price source was used */
  price_source?: string | null;
  /** 30-day average trade price from ESI history (0 if unavailable) */
  avg_30d_price?: number | null;
  /** v1.7 — haul cost per unit of finished product (goods-out leg) */
  haul_cost_per_unit?: number;
  haul_isk_per_m3?: number;
  haul_volume_m3?: number;
}

export interface TopProfitableResponse {
  results: TopProfitableItem[];
  meta: {
    count: number;
    sort: string;
    minProfit: number;
    lastComputed: string | null;
    lastRunStatus: string;
    riskBreakdown: Record<string, number>;
    hasMore?: boolean;
    offset?: number;
  };
}

/** Response from POST /api/ai-chat */
export interface AiChatResponse {
  id?: string;
  type?: string;
  role?: string;
  content?: Array<{ type: string; text?: string }>;
  stop_reason?: string;
  usage?: { input_tokens: number; output_tokens: number };
  error?: string;
  code?: string;
}

/** Material row in /api/item-details response */
export interface ItemDetailMaterial {
  materialId: number;
  name: string;
  needed: number;
  have: number;
  shortage: number;
  unitCost?: number;
  /** Where one unit would come from: the hub's own sell orders, Jita (hub has none), a 30-day average, or nowhere */
  unitScope?: 'hub' | 'jita' | 'history' | 'none' | null;
  totalCost?: number;
  shortfallCost?: number;
  /** The hub's and Jita's sell depth, so the panel can price any quantity (see utils/hubSupply.ts) */
  supply?: MaterialSupply | null;
  /** True if a blueprint exists in the game DB for this material (chain drill-down available) */
  canManufacture?: boolean;
  /** PI tier if this is a planetary commodity: 1=P1 2=P2 3=P3 4=P4. Null/absent if not PI. */
  piTier?: number | null;
}

/** Decryptor stats for the invention UI */
export interface InventionDecryptorStats {
  probMult: number;  // probability multiplier %  (e.g. 80 = +80%)
  runs:     number;  // run modifier added to output BPC
  me:       number;  // ME modifier on output BPC
  te:       number;  // TE modifier on output BPC
  output_runs?: number; // base_runs + runs (populated by server)
}

/** Client-side decryptor definitions (mirrors server DECRYPTORS constant) */
export const INVENTION_DECRYPTORS: Array<{ type: string; name: string } & InventionDecryptorStats> = [
  { type: 'none',                   name: 'No Decryptor',            probMult:   0, runs: 0, me:  0, te:  0 },
  { type: 'optimized_attainment',   name: 'Optimised Attainment',    probMult:  90, runs: 2, me:  1, te: -2 },
  { type: 'attainment',             name: 'Attainment',              probMult:  80, runs: 4, me: -1, te:  4 },
  { type: 'parity',                 name: 'Parity',                  probMult:  50, runs: 3, me:  1, te: -2 },
  { type: 'accelerant',             name: 'Accelerant',              probMult:  20, runs: 1, me:  2, te: 10 },
  { type: 'process',                name: 'Process',                 probMult:  10, runs: 0, me:  3, te:  6 },
  { type: 'symmetry',               name: 'Symmetry',                probMult:   0, runs: 2, me:  1, te:  8 },
  { type: 'optimized_augmentation', name: 'Optimised Augmentation',  probMult: -10, runs: 7, me:  2, te:  0 },
  { type: 'augmentation',           name: 'Augmentation',            probMult: -40, runs: 9, me: -2, te:  2 },
];

/** One datacore (or other consumed material) used per invention attempt */
export interface InventionDatacore {
  materialId:      number;
  name:            string;
  quantity:        number;
  unitPrice:       number;
  totalPerAttempt: number;
}

/** Invention origin info for a T2 item (which T1 blueprint it comes from) */
export interface InventionInfo {
  t1BlueprintId:   number;
  t1BlueprintName: string | null;
  baseProbability: number;
  /** Chance with your own science/encryption skills, before any decryptor (= base when no skills sent) */
  skilledProbability?: number;
  expectedAttempts: number;
  outputRuns:      number;
  /** Expected ISK cost per T2 BPC produced (datacores only, at your skilled chance) */
  perBpcCost:      number;
  datacores:       InventionDatacore[];
}

/** One T2 outcome inventable from a T1 blueprint */
export interface InventionOption {
  t2BlueprintId:    number;
  t2ProductId:      number;
  t2Name:           string;
  t2SellPrice:      number;
  baseProbability:  number;
  /** Chance with your own science/encryption skills, before any decryptor */
  skilledProbability?: number;
  expectedAttempts: number;
  outputRuns:       number;
  /** Expected datacores-only cost per T2 BPC at your skilled chance */
  perBpcCost:       number;
}

/** Full response from POST /api/item-details */
export interface ItemDetailApiResponse {
  name?: string;
  description?: string;
  iconUrl?: string;
  priceHistory?: Array<{
    date: string;
    average: number;
    highest: number;
    lowest: number;
    volume?: number;
    orderCount: number;
  }>;
  /** 'keepstar' when history comes from structure_market_history; absent for Jita ESI */
  priceHistorySource?: string;
  currentPrice?: {
    sell: number;
    buy: number;
    median: number;
    /** 30-day average trade price from ESI history — non-zero when no live sell orders */
    avg30d?: number;
    /** 'jita' = the hub lists none, so this is Jita's lowest sell, not the hub's */
    sellScope?: 'hub' | 'jita';
  };
  /** false while the hub's price cache is loading (no Jita data is quoted in its place) */
  pricesWarm?: boolean;
  buildInfo?: {
    pricesWarm?: boolean;
    blueprintOwned: boolean;
    canBuild: boolean;
    materials: ItemDetailMaterial[];
    totalCost: number;
    profit: number;
    profitMargin: number;
    /** 'live' | 'jita_fallback' | 'history_30d' | 'no_data' — live orders at the hub, Jita's live price (hub lists none), or a historical average */
    sellPriceSource?: string;
  };
  /** v1.12.0 — pricing derived from public single-item exchange contracts in-region. */
  contractPricing?: ContractPricing;
  /** v1.35.0 — for T2 items: origin T1 blueprint + invention materials */
  inventionInfo?: InventionInfo;
  /** v1.35.0 — for T1 items: all T2 products inventable from this blueprint */
  inventionOptions?: InventionOption[];
  /** v1.35.0 — shared datacores for all T1→T2 options (parallel to inventionOptions) */
  inventionDatacores?: InventionDatacore[];
}

/** Contract-derived price range for an item (POST /api/item-details, v1.12.0). */
export interface ContractPricing {
  regionId:    number;
  regionName:  string;
  /** Lowest qualifying single-item contract unit price. */
  low:         number;
  /** Highest. */
  high:        number;
  median:      number;
  /** Suggested sell price (median, nudged toward low end on wide spreads). */
  suggested:   number;
  /** Number of qualifying contracts behind these figures. */
  sampleCount: number;
  /** 'single' (v1) — single-item contracts. */
  source:      string;
  /** ISO timestamp of the ingest that produced this. */
  computedAt:  string;
  /** Human, data-derived explanation of the suggested price. */
  rationale:   string;
}

/** One sub-material in a chain breakdown (POST /api/material-breakdown). Totals are for `quantity`, before hauling. */
export interface BreakdownMaterial {
  materialId: number;
  name: string;
  /** Units needed, with the parent blueprint's ME, your structure and rigs. */
  quantity: number;
  /** Buying them; null = no price. */
  buy: number | null;
  /** Building them, with your Buy | Build choices and job fees; null = not buildable or no price. */
  build: number | null;
  /** Where the buy price came from: the hub's sell orders, partly or wholly Jita's, a 30-day average, or nowhere. */
  priceScope?: 'hub' | 'mixed' | 'jita' | 'history' | 'none';
  /** True if a blueprint/reaction produces this sub-material (further expandable). */
  canManufacture: boolean;
  /** Activity of the sub-material's own blueprint: 1=manufacturing, 9=reaction. Null if not producible. */
  activityId: number | null;
  /** True if the user personally owns a blueprint for this sub-material. */
  blueprintOwned: boolean;
  /** PI tier 1–4, or null. */
  piTier: number | null;
  /** Cheaper sourcing for this node given current prices. */
  recommendation: 'build' | 'buy';
}

/** Full response from POST /api/material-breakdown (one chain level). */
export interface MaterialBreakdownResponse {
  typeId: number;
  manufacturable: boolean;
  /** Activity of the blueprint producing this node: 1=manufacturing, 9=reaction. */
  activityId?: number;
  runs?: number;
  units?: number;
  productQuantity?: number;
  blueprintOwned?: boolean;
  /** The item itself, for `units`. */
  self?: { buy: number | null; build: number | null };
  materials: BreakdownMaterial[];
}

/** One row returned by GET /api/inter-hub-arb */
export interface InterHubArbRow {
  product_id:        number;
  product_name:      string;
  buy_region_id:     number;
  sell_region_id:    number;
  buy_hub_name:      string;
  sell_hub_name:     string;
  buy_at:            number;   // lowest sell order at source hub
  sell_into:         number;   // highest buy order at dest hub
  gross_spread:      number;   // sell_into - buy_at
  gross_margin_pct:  number;
  net_profit:        number;   // after sales tax (tax_rate)
  net_margin_pct:    number;
  volume_m3:         number;   // packaged volume per unit
  isk_per_m3:        number | null;
  avg_daily_volume:  number | null;
  est_daily_profit:  number | null;
  // Live order-book depth (null when hub book not yet loaded)
  sell_orders_at_buy: number | null;
  sell_vol_at_buy:    number | null;
  buy_orders_at_sell: number | null;
  buy_vol_at_sell:    number | null;
  /** sales tax the list used: the pilot's own rate when logged in, else Accounting V at the sell hub */
  tax_rate:           number;
}

/** Haul cost result from GET /api/inter-hub-haul */
export interface InterHubHaulResult {
  haul_enabled:         boolean;
  method:               string;
  method_label:         string;
  service_label:        string | null;
  haul_cost:            number;   // ISK per unit = one trip's cost ÷ units per trip
  trip_cost?:           number;   // one trip's cost
  units_per_trip?:      number;   // units sharing that trip (courier limits, one day's market volume)
  effective_isk_per_m3: number;
  contracts:            number;
  jumps:                number;
  volume_m3:            number;
  /** Character's actual transaction tax rate (Accounting skill) */
  transaction_tax_rate: number;
  /** Character's actual broker fee rate (Broker Relations + standings at sell hub) */
  broker_fee_rate:      number;
  accounting_level:     number;
  broker_relations:     number;
}

/** Response from GET /api/inter-hub-arb */
export interface InterHubArbResponse {
  results:     InterHubArbRow[];
  buy_hub:     string;
  sell_hub:    string;
  count:       number;
  offset:      number;
  has_more:    boolean;
  min_margin:  number;
  sort_by:     string;
}

/** One ranked blueprint in the ME Research ROI table (POST /api/me-research-roi). */
export interface ResearchRoiItem {
  blueprintTypeId: number;
  productId:       number;
  productName:     string;
  /** Current researched ME of the owned BPO. */
  currentME:       number;
  /** Target ME used for the saving calc (default 10). */
  targetME:        number;
  /** Material cost for one run at current ME (sell-sourced). */
  matCostNow:      number;
  /** Material cost for one run at target ME. */
  matCostTarget:   number;
  /** ISK saved per run by researching current → target ME. */
  savingPerRun:    number;
  /** Saving as a % of current material cost. */
  pctSaving:       number;
  productQuantity: number;
  /** Estimated seconds to research current → target ME. Null until SDE research_time imported. */
  researchTimeSec: number | null;
}

/** Full response from POST /api/me-research-roi. */
export interface ResearchRoiResponse {
  items: ResearchRoiItem[];
  /** True when at least one blueprint had research_time (SDE imported). */
  research_time_available: boolean;
  target_me?: number;
  region_id?: number;
}

// ══════════════════════════════════════════════════════════════════════════
// 4. AUTH TYPES
// ══════════════════════════════════════════════════════════════════════════

export type AuthStatus = 'idle' | 'exchanging' | 'loading' | 'authed' | 'error';

/**
 * v1.5 — An additional EVE character loaded alongside the primary.
 * Data is loaded from ESI just like the primary character and stored
 * in sessionStorage under forge_alt_tokens.
 */
export interface AltCharacter {
  characterId:       number;
  name:              string;
  token:             string;
  blueprints:        EsiBlueprint[];
  assets:            EsiAsset[];
  skills:            Array<{ skill_id: number; active_skill_level: number }>;
  activeJobs:        ActiveJob[];
  walletISK:         number;
  blueprintCount:    number;
  bpoCount:          number;
  activeJobCount:    number;
  hasStandingsScope: boolean;
  /** True while this alt's ESI data is being fetched */
  loading:           boolean;
  error:             string | null;
}

/**
 * A character the server has remembered under the current main (encrypted
 * refresh token held server-side — never sent to the client). Shown in the
 * "Manage Characters" modal and the login-time restore prompt.
 */
export interface RememberedCharacter {
  characterId: number;
  name:        string;
  /** ISO timestamp of last use (or capture, if never restored) */
  lastUsedAt:  string;
  /** True if EVE SSO now requires scopes this character wasn't captured with — needs re-adding via SSO */
  needsReauth: boolean;
}

/** Minimal per-character identity needed for PI fetching */
export interface PiCharacter {
  characterId: number;
  name:        string;
  token:       string;
}

/** Per-character slot summary passed to the Queue Planner */
export interface QueueCharacter {
  characterId: number;
  name:        string;
  token:       string;
  /** Manufacturing + Reaction slots combined — for display totals only (e.g. the summary bar). Never used for allocation: the two are independent pools in-game (Mass Production/Advanced Mass Production skills vs. Mass Reactions/Advanced Mass Reactions skills), so a manufacturing job can't occupy a reaction slot or vice versa. */
  totalSlots:  number;
  freeSlots:   number;
  /** Base 1 + Mass Production + Advanced Mass Production (skills 3387/24625) minus active activity_id===1 jobs. */
  mfgTotalSlots:      number;
  mfgFreeSlots:       number;
  /** Base 1 + Mass Reactions + Advanced Mass Reactions (skills 45748/45749) minus active activity_id===9 jobs. */
  reactionTotalSlots: number;
  reactionFreeSlots:  number;
  activeJobs:  ActiveJob[];
  /** skill_id → trained level, used for per-character blueprint skill checks */
  skills:      Record<number, number>;
}

// ══════════════════════════════════════════════════════════════════════════
// 5. v1.2.0 — TRUE PROFIT TYPES
// ══════════════════════════════════════════════════════════════════════════

/** System autocomplete result from GET /api/system-search */
export interface SystemSearchResult {
  system_id:   number;
  system_name: string;
  /** Security status (rig bonuses scale by its class); null when unknown */
  security?:   number | null;
}

export type HaulMethod = 'user_defined' | 'red_frog' | 'black_frog' | 'pushx' | 'self_haul';

/** Character manufacturing setup — stored in character_industry_settings */
export interface IndustrySettings {
  system_id:            number | null;
  system_name:          string | null;
  structure_type_id:    number | null;
  /** JSON-encoded array of rig type_ids */
  rig_ids:              string;
  /** Stored as percentage 0–100 */
  facility_tax:         number;
  /** Structure this setup was matched to from the character's own jobs (set by the server) */
  structure_id?:         number | null;
  structure_name?:       string | null;
  /** Security status of system_id and its class — rig bonuses scale by it (set by the server) */
  system_security?:      number | null;
  security_class?:       'hi' | 'low' | 'null' | null;
  /** Saved rig ids that no longer exist in the game data (set by the server) */
  invalid_rig_ids?:      number[];
  /** Region ID of the hub where materials are sourced (default 10000002 = Jita) */
  material_region_id?:   number;
  material_region_name?: string | null;
  /** v1.6 — Haulage (Phase 1 compat) */
  haul_enabled:          boolean;
  leg1_haul_rate:        number;   // ISK/m³ (user_defined)
  leg2_haul_rate:        number;
  /** v1.7 — Phase 2 method + per-method params */
  leg1_method?:          HaulMethod;
  leg2_method?:          HaulMethod;
  leg1_collateral?:      number;
  leg2_collateral?:      number;
  leg1_isk_per_jump?:    number;
  leg2_isk_per_jump?:    number;
  leg1_flat_total?:      number;
  leg2_flat_total?:      number;
  leg1_service_label?:   string | null;
  leg2_service_label?:   string | null;
  leg1_self_char_id?:    number | null;
  leg1_self_ship?:       string | null;
  leg1_self_fuel?:       number;
  leg2_self_char_id?:    number | null;
  leg2_self_ship?:       string | null;
  leg2_self_fuel?:       number;
  /** v1.35.0 — invention-specific settings (separate structure may differ from mfg) */
  invention_rig_ids?:    string;
  invention_system_id?:  number | null;
  invention_system_name?: string | null;
  /** Reaction (refinery) setup: Athanor/Tatara + reactor rigs. Null structure = none saved (only the Reactions skill counts). */
  reaction_structure_type_id?: number | null;
  reaction_rig_ids?:           string;
  reaction_system_id?:         number | null;
  reaction_system_name?:       string | null;
  reaction_facility_tax?:      number;
  reaction_system_security?:   number | null;
  /** v1.35.0 — inter-hub independent haul config */
  interhub_haul_enabled?:  boolean;
  interhub_method?:        string;
  interhub_haul_rate?:     number;
  interhub_isk_per_jump?:  number;
  interhub_flat_total?:    number;
  interhub_self_fuel?:     number;
  interhub_collateral?:    number;
  interhub_service_label?: string | null;
  interhub_self_char_id?:  number | null;
  interhub_self_ship?:     string | null;
}

/** One Standup manufacturing rig as published by CCP (GET /api/industry-rigs) */
export interface IndustryRigStat {
  name:    string;
  size:    'M' | 'L' | 'XL';
  family:  string;
  /** Material reduction at highsec, % */
  matPct:  number;
  /** Thukker rigs only: a second, separate material bonus on capital components, % */
  thukkerMatPct?: number;
  /** Time reduction at highsec, % */
  timePct: number;
  /** Multiplier applied to the bonuses by system security class */
  sec:     { hi: number; low: number; null: number };
  /** Reactor rig (fits a refinery) rather than an engineering-complex rig */
  reaction?: boolean;
}

export interface IndustryRigsResponse {
  rigs: Record<string, IndustryRigStat>;
  structures: Record<string, { name: string; matMult: number; costMult: number; timeMult: number; refinery?: boolean; rigSize?: 'M' | 'L' }>;
}

/** One suggestion from GET /api/structure-fit-suggestions (anonymous, counts only) */
export interface StructureFitSuggestion {
  /** True when the report is for the same structure as the requester's own (never reveals which) */
  same_structure:   boolean;
  rig_ids:          number[];
  rig_names:        string[];
  facility_tax:     number;
  reports:          number;
}

/** GET /api/job-cost-check — estimated vs actual job install cost */
export interface JobCostCheck {
  configured: boolean;
  jobs: Array<{ name: string; runs: number; actual: number; predicted: number; diff_pct: number | null }>;
  skipped?: { other_facility: number; not_manufacturing: number; no_cost: number; no_recipe: number };
  summary: { compared: number; actual_total: number; predicted_total: number; diff_pct: number | null } | null;
}

// ══════════════════════════════════════════════════════════════════════════
// 7. v1.4.0 — CORP TYPES
// ══════════════════════════════════════════════════════════════════════════

/** Response from GET /api/corp/status */
export interface CorpStatus {
  configured:          boolean;
  corp_id?:            number;
  corp_name?:          string;
  director_char_name?: string;
  last_refresh_at?:    string | null;
  last_refresh_status?: string | null;
}

/** Response from GET /api/corp/access-status */
export interface CorpAccessStatus {
  hasAccess: boolean;
  method?:   'admin' | 'director' | 'ceo';
}

/** One corp blueprint row from GET /api/corp/blueprints */
export interface CorpBlueprint {
  item_id:             number;
  type_id:             number;
  product_id:          number | null;
  name:                string;
  bp_type:             'BPO' | 'BPC';
  quantity:            number;
  runs:                number;
  me:                  number;
  te:                  number;
  location_id:         number | null;
  location_flag:       string | null;
  fetched_at:          string;
}

/** One corp asset row (aggregated by type_id) from GET /api/corp/assets */
export interface CorpAsset {
  type_id:         number;
  name:            string;
  total_quantity:  number;
  fetched_at:      string;
}

/** One corp industry job row from GET /api/corp/jobs */
export interface CorpJob {
  job_id:              number;
  installer_id:        number | null;
  installer_name:      string;
  blueprint_type_id:   number | null;
  blueprint_name:      string;
  product_type_id:     number | null;
  product_name:        string;
  activity_id:         number | null;
  runs:                number | null;
  status:              string | null;
  start_date:          string | null;
  end_date:            string | null;
  duration:            number | null;
  fetched_at:          string;
}

/** Paging/refresh info on the corp blueprint and asset lists; safety_hidden counts rows locked in Asset Safety wraps. */
export interface CorpListMeta { total: number; safety_hidden?: number; last_refresh_at: string | null }

/** Response from GET /api/corp/blueprints */
export interface CorpBlueprintsResponse {
  blueprints: CorpBlueprint[];
  meta: CorpListMeta;
}

/** Response from GET /api/corp/assets */
export interface CorpAssetsResponse {
  assets: CorpAsset[];
  meta: CorpListMeta;
}

/** Response from GET /api/corp/jobs */
export interface CorpJobsResponse {
  jobs: CorpJob[];
  meta: { count: number; last_refresh_at: string | null };
}

/** Full response from POST /api/true-cost */
/** Building a batch compared with buying the same units at the sell hub and hauling them in. */
export interface MakeOrBuy {
  units:         number;
  make:          { goods: number; haul: number; total: number };
  buy:           { goods: number; haul: number; total: number; from_jita: boolean };
  verdict:       'make' | 'buy';
  saves:         number;
  used_in:       string[];
  haul_included: boolean;
}

export interface TrueCostResponse {
  make_or_buy?:        MakeOrBuy | null;
  product_id:          number;
  runs:                number;
  /** Sale value of everything the runs make */
  sell_price:          number;
  /** Items the runs make */
  units:               number;

  total_material_cost: number;

  mfg_fees: {
    total:                number;
    system_cost_index:    number;
    system_cost_bonuses:  number;
    facility_tax:         number;
    scc_surcharge:        number;
    alpha_clone_tax:      number;
    estimated_item_value: number;
    /** Install fees of the component jobs you build (already in `total`); 0 when every component is bought. */
    component_fees?:      number;
  };

  /** Which components are built (your "I build this" ticks, blueprint held) and what that adds. null = everything bought. */
  build_chain?: {
    built: { type_id: number; name: string; units: number; runs: number; me: number; te: number; seconds: number; job_fee: number }[];
    seconds:  number;
    job_fees: number;
    /** Ticked, but you hold no blueprint for them, so they are bought. */
    ignored_ids: number[];
  } | null;

  sales_tax: {
    total:                  number;
    broker_fee:             number;
    broker_fee_rate:        number;
    broker_relations_level: number;
    faction_standing:       number;
    corp_standing:          number;
    transaction_tax:        number;
    transaction_tax_rate:   number;
    accounting_level:       number;
  };

  /** v1.35.0 — Invention overhead (Box 4b). Null for non-T2 products. */
  invention_cost?: {
    total:                 number;
    per_bpc_cost:          number;
    effective_probability: number;
    base_probability:      number;
    skill_factor:          number;  // 1 + enc/40 + sci1/30 + sci2/30
    skill_bonus:           number;  // = skill_factor - 1 (kept for backward compat)
    expected_attempts:     number;
    datacores_cost:             number;
    job_cost:                   number;
    decryptor_cost:             number;  // amortized decryptor buy cost
    dc_cost_per_attempt:        number;
    decryptor_cost_per_attempt: number;
    job_cost_per_attempt:       number;
    decryptor_type:             string;
    decryptor:                  InventionDecryptorStats;
    output_runs:           number;  // base runs + decryptor run modifier
    datacores: InventionDatacore[];
    skills: Array<{ skillId: number; level: number }>;
  } | null;

  /** v1.6/v1.7 — Haulage (Box 5). Zero values when haul not configured. */
  haul_cost: {
    total:          number;
    leg1_cost:      number;
    leg2_cost:      number;
    /** Jita → build-system freight for the materials the buy hub can't supply (costed with the Leg 1 settings) */
    import_leg_cost?:        number;
    import_leg_volume_m3?:   number;
    import_leg_jumps?:       number;
    /** false when the route couldn't be looked up — the import freight is then NOT included */
    import_leg_route_known?: boolean;
    /** false when the Leg 1 / Leg 2 route couldn't be looked up — that freight is then NOT included */
    leg1_route_known?:       boolean;
    leg2_route_known?:       boolean;
    leg2_configured?:        boolean;
    haul_enabled?:           boolean;
    /** haulage is on AND Leg 1 has a rate/method — i.e. import freight can actually be costed */
    leg1_configured?:        boolean;
    leg1_volume_m3: number;
    leg2_volume_m3: number;
    /** Phase 1 compat — raw ISK/m³ for user_defined; 0 for provider methods */
    leg1_rate:      number;
    leg2_rate:      number;
    /** Phase 2 */
    leg1_method:               string;
    leg2_method:               string;
    leg1_jumps:                number;
    leg2_jumps:                number;
    leg1_isk_per_m3_effective: number;
    leg2_isk_per_m3_effective: number;
    leg1_contracts:            number;
    leg2_contracts:            number;
    leg1_collateral:           number;
    leg2_collateral:           number;
    leg1_service_label:        string | null;
    leg2_service_label:        string | null;
    leg1_self_ship:            string | null;
    leg2_self_ship:            string | null;
    provider_rates_as_of:      string | null;
  };

  true_profit:  number;
  true_margin:  number;
  region_id:    number;
  prices_warm:  boolean;
  /** True when the lowest sell order is >3× median — profit calculated using median instead. */
  sell_price_anomaly?: boolean;
  setup_configured: boolean;

  /** v1.17.0 — effective build time + ISK/hr (incl. TE, Industry skills, structure TE, implant) */
  time?: {
    base_build_seconds:      number;
    effective_build_seconds: number;
    /** Component jobs you build, in seconds (0 = everything bought) */
    chain_seconds?:          number;
    /** This job plus the component jobs: what ISK/hr is over */
    total_seconds?:          number;
    isk_per_hour:            number;
    te_pct:                  number;
    industry_level:          number;
    advanced_industry_level: number;
    structure_te_bonus_pct:  number;
    /** Combined build-time multiplier: TE × skills (incl. science) × structure × covering rigs × implant */
    time_multiplier?:        number;
    is_reaction?: boolean;
    mfg_implant:    { name: string; pct: number } | null;
    reproc_implant: { name: string; pct: number } | null;
  };

  manufacturing_setup: {
    system_id:         number | null;
    system_name:       string;
    structure_type_id: number | null;
    structure_label:   string;
    rig_ids:           number[];
    facility_tax_pct:  number;
    sci_raw:           number;
    /** v1.9.3 — Effective ME breakdown */
    is_t2?:              boolean;
    blueprint_me?:       number;  // T1: researched BPO ME; T2: t2_base_me + decryptor_me_bonus
    t2_base_me?:         number | null;
    decryptor_me_bonus?: number | null;
    structure_me_bonus?: number;
    rig_me_bonus?:       number;
    effective_me?:       number;
    /** The one multiplier every material quantity uses (blueprint ME × structure × covering rigs) */
    material_multiplier?: number;
    structure_cost_mult?: number;
    system_security?:     number | null;
    security_class?:      'hi' | 'low' | 'null' | null;
    security_known?:      boolean;
    product_family?:      string | null;
    product_family_known?: boolean;
    /** Saved rig ids that do not exist in the game data (counted as no bonus) */
    invalid_rig_ids?:     number[];
    /** Real rigs that cannot apply (wrong size for the structure, NPC station, or beyond 3 slots) */
    ignored_rig_ids?:     number[];
    /** Every saved rig with its real, security-scaled stats and whether it covers this item */
    rigs?: Array<{
      id: number; name: string; size: 'M' | 'L' | 'XL';
      applies: boolean;
      base_me_pct: number; eff_me_pct: number;
      base_te_pct: number; eff_te_pct: number;
      security_mult: number;
    }>;
  };

  /** Where skills/standings came from: live session, saved snapshot, or none (⇒ level-0 fees/times) */
  skills_source?:        'session' | 'snapshot' | 'none';
  skills_updated_at?:    string | null;
  /** 'hub'/'region' = the sell hub's own lowest sell (station / region-wide); 'jita' = none listed there, so Jita's lowest sell and the sale is assumed at Jita */
  sell_price_scope?:     'hub' | 'region' | 'jita' | null;
  /** The hub the sale (fees, freight) is priced at: the sell hub, or Jita when sell_price_scope is 'jita' */
  sell_hub_id?:          number;
  sell_listing?: { units_listed: number | null; hub_highest_buy: number; spread_ratio: number | null } | null;
  /** Of the buy hub's OWN prices: how many came from the hub station vs the region-wide fallback */
  material_price_scope?: { hub: number; region: number } | null;
  /** How each material was bought: the hub's own orders, imported from Jita, or short on both */
  material_sourcing?: {
    lines: Array<{
      material_id: number; qty: number; scope: 'hub' | 'mixed' | 'jita' | 'history' | 'none';
      hub_qty: number; jita_qty: number; unfilled_qty: number;
      unit_cost: number; cost: number; hub_cost: number; import_cost: number;
      approx: boolean; short_stock: boolean;
    }>;
    jita_lines: number; mixed_lines: number; short_lines: number;
    import_cost: number;
    /** true when Jita's prices aren't loaded, so imports couldn't be priced */
    jita_unavailable: boolean;
  } | null;
}

/** v1.33.3 — one material's live sell-order check from /api/material-stock-check */
export interface MaterialStockCheckResult {
  materialId:   number;
  needed:       number;
  /** Cumulative sell-order volume available right now (all orders, not just the cheapest) */
  availableQty: number;
  orderCount:   number;
  /** Real walked-book cost to buy min(availableQty, needed) units */
  cost:         number;
  /** true when availableQty >= needed — the hub alone can fill this shortage right now */
  covered:      boolean;
  /** units (and their cost) that have to be imported from Jita because the hub can't supply them */
  importQty?:   number;
  importCost?:  number;
  scope?:       'hub' | 'mixed' | 'jita' | 'history' | 'none';
  shortStock?:  boolean;
}

export interface MaterialStockCheckResponse {
  /** 'ok' = fully fixable now; 'mixed' = one or more materials are thin; 'blocked' = stock is fine but cost > wallet */
  verdict:   'ok' | 'mixed' | 'blocked';
  /** Full cost of the purchase: what the hub supplies plus what is imported from Jita */
  totalCost: number;
  wallet:    number;
  materials: MaterialStockCheckResult[];
  /** false while the hub's price cache is loading — ask again shortly */
  pricesWarm?: boolean;
}

// ── 7. STATION TRADING TYPES (v1.27.0) ──────────────────────────────────────

export interface TradingDepthLevel {
  price: number;
  qty:   number;
}

export interface TradingScanItem {
  typeId:        number;
  name:          string;
  sell:          number;
  buy:           number;
  netProfit:     number;
  netMarginPct:  number;
  brokerFeeBuy:  number;
  brokerFeeSell: number;
  transTax:      number;
  sellOrders:    number;
  buyOrders:     number;
  sellQtyTop:    number;
  buyQtyTop:     number;
  avgDailyVol:   number;
  sampleDays:    number;
  iskPerDay:     number;
  sellDepth:     TradingDepthLevel[];
  buyDepth:      TradingDepthLevel[];
}

export interface TradeHub {
  id:    string;
  name:  string;
  label: string;
}

export interface TradingMeta {
  hubId:        string;
  station:      string;
  stationLabel: string;
  stationId:    number;
  regionId:     number;
  updatedAt:    number | null;
  ageSec:       number | null;
  expiresInSec: number | null;
  types:        number;
  warming:      boolean;
  lastError:    string | null;
}

export interface TradingScanResponse {
  results:            TradingScanItem[];
  total:              number;
  totalMatched:       number;   // before 500-result cap
  jitaBookSize:       number;
  coveredWithVolume:  number;
  hubVolumeEnriched?: boolean;
  brokerFeeRate:      number;
  transactionTaxRate: number;
  sessionCached?:     boolean;  // false = session not yet pushed, fees are defaults
  meta:               TradingMeta;
}

export interface TradingWatchlistEntry {
  typeId: number;
  name:   string;
}

export interface CharacterOrder {
  order_id:      number;
  type_id:       number;
  name:          string;
  price:         number;
  volume_remain: number;
  volume_total:  number;
  is_buy_order:  boolean;
  duration:      number;
  issued:        string;
  location_id:   number;
  range:         string;
  isUndercut:    boolean;
  undercutBy:    number;
  bookBest:      number | null;
}

export interface CharacterOrdersResponse {
  orders: CharacterOrder[];
  meta:   TradingMeta;
}

// ── LP Store (v1.36.0) ───────────────────────────────────────────────────────

export interface LPOfferRequiredItem {
  type_id:    number;
  name:       string;
  quantity:   number;
  unit_price: number;
  total_cost: number;
}

export interface LPOffer {
  offer_id:       number;
  corp_id:        number;
  corp_name:      string;
  faction_id:     number | null;
  faction_name:   string | null;
  type_id:        number;
  item_name:      string;
  quantity:       number;
  lp_cost:        number;
  isk_cost:       number;
  required_items: LPOfferRequiredItem[];
  jita_buy:       number;
  revenue:        number;
  req_cost:       number;
  /** true when a required item has no sell order at the hub — its cost (and so ISK/LP) is unknown */
  req_unpriced?:  boolean;
  net_isk:        number;
  isk_per_lp:     number;
  volume:         number | null;
  category_name:  string | null;
}

export interface LPFaction {
  faction_id:  number;
  faction_name: string;
  corp_count:  number;
}

export interface LPCorp {
  corp_id:     number;
  corp_name:   string;
  offer_count: number;
}

export interface LPStoreResponse {
  offers:               LPOffer[];
  total:                number;
  prices_live:          boolean;
  hub_name?:            string;
  transaction_tax_rate?: number;
  session_cached?:       boolean;
}


/** Per-blueprint profitability from /api/blueprint-profits (the same data as Market Opportunities). */
export interface BlueprintProfit {
  figureState?: 'pending' | 'unpriced' | 'net';
  profit:         number;
  margin:         number;
  iskPerHour:     number;
  sellPrice?:     number;
  materialCost?:  number;
  buildTime?:     number;
  liquidityRisk?: string;
  /** true when owned assets + wallet ISK cover one run's materials at this blueprint's ME */
  canBuildNow?:   boolean;
  /** Components your "I build this" ticks build in these figures (absent = everything bought) */
  builtComponents?: string[];
}

/** Sections of the Setup page the app can jump straight to */
export type SetupSection = 'haulage' | 'refining';

// ── Refining Setup (Setup page → Refining; see server/lib/refining.js) ──────────────────────────────────────────────────
export interface RefiningFacility {
  kind:               'npc' | 'structure';
  name:               string;
  plant_pct?:         number;          // NPC station only: its reprocessing plant efficiency, 30–50
  structure_type_id?: number;          // Upwell structure only
  rig_ids?:           number[];
  tax_pct:            number;
  system_id:          number | null;
  system_name:        string | null;
  system_security?:   number | null;
}
export interface RefiningStructureInfo { name: string; size: 'M' | 'L' | 'XL'; bonusPct: number }
export interface RefiningRigInfo {
  name: string; size: 'M' | 'L' | 'XL'; group: number; classes: Array<'asteroid' | 'ice' | 'moon'>; rigPct: number;
  sec: { hi: number; low: number; null: number };
}
export interface RefiningSetupResponse {
  facilities:           RefiningFacility[];
  default_index:        number;
  refiner_character_id: number | null;
  refiner_name:         string | null;
  structures:           Record<string, RefiningStructureInfo>;
  rigs:                 Record<string, RefiningRigInfo>;
  max_locations:        number;
}
/** GET /api/refining/item/:typeId — the item panel's refining section */
export interface RefiningItemResponse {
  refinable:   boolean;
  name?:       string;
  reprocess_batch_units?: number | null;
  reprocessing?: {
    yield_pct: number | null;
    per_batch_of_units: number | null;
    outputs: Array<{ name: string; quantity: number; m3_each: number | null; m3_total: number | null; share_of_output_m3_pct?: number }>;
    output_m3_per_batch: number | null;
    input_m3_per_batch: number | null;
    quantities_are_at_default_50_percent?: boolean;
    yield_basis: {
      source: string; needs?: 'setup' | 'skills' | 'facility'; message?: string;
      facility?: { kind: string; name: string | null }; facility_base_pct?: number; rig_used?: string | null;
      skills_used?: Record<string, number>; implant_pct?: number; refiner?: string; saved_locations?: string[]; note?: string; assumed_facility?: boolean; implant_options?: Array<{ id: number; name: string; pct: number }>;
    };
  };
  advice?: string | null;
}

/** GET /api/components */
export interface ComponentItem { typeId: number; name: string; blueprintId: number }
export interface ComponentCatalogue { groups: { label: string; items: ComponentItem[] }[] }

/** POST /api/shopping-list */
export interface ShoppingListResponse {
  lines: { typeId: number; name: string; need: number; have: number; toBuy: number; cost: number | null; priceScope: string | null;
    /** What you hold, used or not. */
    owned?: number;
    /** A part being built, listed because you hold some: units still to build. */
    building?: number }[];
  goods: number | null;
  /** The trip from the buy hub; null = no haulage set up, nothing to carry, or the route is unknown. */
  haulingHub: number | null;
  /** The second trip, from Jita, for what the buy hub can't supply. */
  haulingJita: number | null;
  total: number | null;
  haulRouteKnown: boolean;
  stockKnown: boolean;
  /** Ticked Build but bought: no blueprint held. */
  ignoredIds?: number[];
}
