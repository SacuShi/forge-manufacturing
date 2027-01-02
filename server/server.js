// F.O.R.G.E. Server v1.0.0.0
// All blueprint/item data from SQLite, not APIs
// Pre-computed profitability + 4-tier filtering with severity levels (CRITICAL vs WARNING)
// + Comprehensive security: auth, rate limiting, input validation

const express = require('express');
const cors = require('cors');
const path = require('path');
const helmet = require('helmet');
const security = require('./forge-security');
const { keepstarGate } = require('./lib/keepstar-access');
const { recordActivity } = require('./lib/activity');

// ── PATH-SENSITIVE LINES — DO NOT CHANGE TO RELATIVE PATHS ──────────────────
// PM2's cwd is unreliable. These three lines MUST use __dirname.
// Using bare relative paths causes a silent outage: server starts and responds
// 404/500 but env vars are missing. This has caused three production outages (June 2026).
// Do not 'simplify' these. Any agent or developer who removes __dirname here is wrong.
require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const config = require('./lib/config');
const logger = require('./lib/logger');
const { forwardRejectionsOn, createErrorHandler, clientErrMsg } = require('./lib/http-errors');
const { initDatabase, dbAll, dbGet, dbRun } = require('./lib/db');
const { runMigrations } = require('./lib/migrations');
const { DECRYPTORS, decryptorTypeIds } = require('./lib/invention');
const scheduler = require('./lib/scheduler');
const market = require('./lib/market-cache'); // live values (historyPriceMap, name maps, jitaPricesCacheExpiry) are read as market.<name>
const { ensureHubPollerRunning, loadHubSnapshots, markTradingActivity } = require('./lib/hub-pollers');
const {
  warmAllRegions, loadHistoryPriceMap, loadGlobalItemNameMap,
  loadBlueprintMaterialsCache, blueprintMaterialsCache,
} = market;
const {
  cacheStructureToken, pollKeepstarHistory, KS_POLL_INTERVAL_MS,
} = require('./lib/keepstar-token');
const { loadSkillSnapshots } = require('./lib/character-session');
{
  const missing = config.missingRecommended();
  if (missing.length) logger.warn(`⚠ Not configured (the features that need them will return errors): ${missing.join(', ')}`);
}

// ── Push notifications (web-push) ─────────────────────────────────────────────
// Must be after dotenv.config() so VAPID keys are available in process.env.
// null when web-push is not installed or VAPID keys are absent — all push
// endpoints degrade gracefully when this is null.
let webpush = null;
try {
  webpush = require('web-push');
  if (config.vapid.publicKey && config.vapid.privateKey) {
    webpush.setVapidDetails(
      'mailto:admin@forge-ukc.com',
      config.vapid.publicKey,
      config.vapid.privateKey
    );
    logger.info('✓ Push notifications: VAPID configured');
  } else {
    logger.warn('⚠ Push notifications: VAPID keys not set in .env — push disabled');
    webpush = null;
  }
} catch { logger.warn('⚠ Push notifications: web-push not installed — push disabled'); }

const app = express();
// Express 4 ignores rejected promises from async handlers; forward them to the error handler (registered last).
forwardRejectionsOn(app);
forwardRejectionsOn(express.Router);
app.set('trust proxy', 1); // Trust Cloudflared proxy
const PORT = config.port;

// ── Global process error handlers ────────────────────────────────────────────
process.on('unhandledRejection', (reason) => {
  logger.error('⚠ Unhandled promise rejection:', reason);
});
process.on('uncaughtException', (err) => {
  logger.error('⚠ Uncaught exception:', err);
  process.exit(1);
});

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", "https://cdn.tailwindcss.com", "https://unpkg.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      connectSrc: ["'self'", "https://login.eveonline.com", "https://esi.evetech.net", "https://evetycoon.com"],
      imgSrc: ["'self'", "data:", "https:", "blob:"],
      fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"]
    }
  },
  hsts: { maxAge: 31536000, includeSubDomains: true }
}));

// CORS - restrict to your domain only
app.use(cors({
  origin: ['https://forge-ukc.com', 'http://localhost:3000'],
  credentials: true,
  methods: ['GET', 'POST', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Viewer-Token']
}));

app.use(express.json({ limit: '5mb' })); // Allows session data upload (assets/blueprints)
app.use(keepstarGate); // C-J6MT data only for those with access to that market
app.use(recordActivity); // daily usage count for /stats/
// Built files carry a hash in their name, so browsers may keep them for good. A missing one (asked for during a deploy)
// must never be cached, or Cloudflare keeps serving that 404 for hours.
const ASSETS_DIR = path.join(__dirname, 'public', 'assets');
app.use('/assets', express.static(ASSETS_DIR, { maxAge: '1y', immutable: true }));
app.use('/assets', (req, res) => res.status(404).set('Cache-Control', 'no-store').end());
app.use(express.static(path.join(__dirname, 'public'))); // __dirname required — see PATH-SENSITIVE comment above

// SQLite Database
const DB_PATH = path.join(__dirname, '../forge-db/forge.db');

scheduler.startCorpRefreshSchedule();

// ── Routes ─────────────────────────────────────────────────────────────────────
// Every module registers its own full paths (see routes/). The order is kept as it was before server.js was split;
// the route-table test fails if a route is lost, duplicated or reordered against one it overlaps.
app.use(require('./routes/auth'));                                             // login, "Remember my characters"
app.use(require('./routes/session')({ cacheStructureToken }));                 // session upload, skill snapshot
app.use(require('./routes/corp'));                                             // Corp tab
app.use(require('./routes/profit-lists'));                                     // top profitable, search, inter-hub
app.use(require('./routes/admin'));                                            // admin-key endpoints, /health
app.use(require('./routes/items'));                                            // item panel, prices, blueprints
app.use(require('./routes/profitability'));                                    // owned-blueprint analysis
app.use(require('./routes/true-cost'));                                        // True Profit
app.use(require('./routes/pi'));                                               // Planetary Interaction
app.use(require('./routes/queue-planner'));
app.use(require('./routes/ai'));                                               // AI advisor
app.use(require('./routes/lp-store'));
app.use(require('./routes/keepstar'));
app.use(require('./routes/market'));
app.use(require('./routes/trading'));                                          // station trading
app.use(require('./routes/chat-history'));
app.use(require('./routes/ticker'));
app.use(require('./routes/locations'));
app.use(require('./routes/reference-data'));
app.use(require('./routes/industry-settings')({ blueprintMaterialsCache }));  // Mfg Setup
app.use(require('./routes/refining'));                                          // Refining Setup + item yield
const pushRoutes = require('./routes/push');
app.use(pushRoutes({ security, dbRun, dbAll, webpush }));                      // push notifications
app.use(require('./routes/pi-planner')({ dbAll, dbGet, security }));           // PI Planner
app.use(require('./routes/pi-saved-plans'));                                   // PI Planner saved plans
app.use(require('./routes/icons')({ security }));                              // icon proxy + blueprint icon warm-up

// START SERVER
initDatabase(DB_PATH).then(async () => {
  // Run v0.9.0 migrations
  await runMigrations();

  // Load 30-day history price map from DB (populated by volume enrichment)
  await loadHistoryPriceMap();

  // Load static SDE caches — must run before loadHubSnapshots (refreshHubNameMap uses globalItemNameMap)
  await loadGlobalItemNameMap();
  await loadBlueprintMaterialsCache();
  await loadSkillSnapshots();

  // Resolve decryptor type_ids from items table for market price lookups
  const decryptorNames = Object.values(DECRYPTORS).map(d => d.name).filter(Boolean);
  if (decryptorNames.length) {
    const placeholders = decryptorNames.map(() => '?').join(',');
    const rows = await dbAll(`SELECT type_id, name FROM items WHERE name IN (${placeholders})`, decryptorNames);
    for (const row of rows) {
      const key = Object.keys(DECRYPTORS).find(k => DECRYPTORS[k].name === row.name);
      if (key) decryptorTypeIds[key] = row.type_id;
    }
    logger.info(`✓ Decryptor type IDs resolved: ${Object.keys(decryptorTypeIds).join(', ')}`);
  }

  // Load hub book snapshots so the trading scanner has instant data before the first live poll.
  await loadHubSnapshots();

  // Pre-warm all manufacturing region price caches so the first user request after restart
  // never hits prices_warm=false. Re-warm every 55 min to stay ahead of the 1-hour TTL.
  warmAllRegions().catch(err => logger.warn('⚠ Initial region price warm failed:', err.message));
  setInterval(() => {
    warmAllRegions().catch(err => logger.warn('⚠ Region price refresh failed:', err.message));
  }, 55 * 60 * 1000);

  // prevent idle-stop from firing before any real user request arrives.
  markTradingActivity();
  ensureHubPollerRunning('jita');

  // Keepstar history poller — run once at startup then every 4 hours
  pollKeepstarHistory();
  setInterval(pollKeepstarHistory, KS_POLL_INTERVAL_MS);

  app.use(createErrorHandler({ logger, clientErrMsg })); // must stay after every route

  app.listen(PORT, '0.0.0.0', () => {
    logger.info(`
╔════════════════════════════════════════════╗
║      F.O.R.G.E. Server v1.0.0.0 Running      ║
║     http://localhost:${PORT}               ║
║     Database: SQLite                        ║
║     Security: ENABLED ✓                     ║
║     Pre-Compute: ENABLED ✓                  ║
║     4-Tier + Severity: ENABLED ✓            ║
║     AI Tracking: ENABLED ✓                  ║
╚════════════════════════════════════════════╝
`);

    scheduler.startScheduledJobs({
      webpush,
      checkPushJobs: () => pushRoutes.checkJobCompletions({ dbRun, dbAll, webpush }),
    });
  });

  // Error handler must be after all routes
  app.use(security.errorHandler);
}).catch(err => {
  logger.error('Failed to start server:', err.message);
  process.exit(1);
});
