'use strict';
// Who used FORGE on which day (one row per character per day, nothing else), and the totals for /stats/.
const logger = require('./logger');
const { dbAll, dbGet, dbRun } = require('./db');

// Dated records FORGE already held: they give the page a starting history.
const HISTORY = [
  ['character_industry_settings', 'updated_at'], ['character_ticker_config', 'updated_at'], ['chat_history', 'timestamp'],
  ['ai_usage', 'created_at'], ['push_subscriptions', 'created_at'], ['remembered_characters', 'last_used_at'],
  ['skill_snapshots', 'updated_at'],
];

async function initActivity() {
  await dbRun(`CREATE TABLE IF NOT EXISTS character_activity (
    character_id INTEGER NOT NULL,
    day          TEXT    NOT NULL,
    PRIMARY KEY (character_id, day)
  )`);
  if (await dbGet('SELECT 1 FROM character_activity LIMIT 1')) return;
  for (const [table, at] of HISTORY) {
    // Stored as text, or as a number of milliseconds.
    const day = `date(CASE WHEN typeof(${at}) = 'integer' THEN datetime(${at} / 1000, 'unixepoch') ELSE ${at} END)`;
    await dbRun(`INSERT OR IGNORE INTO character_activity (character_id, day)
      SELECT CAST(character_id AS INTEGER), ${day} FROM ${table}
      WHERE CAST(character_id AS INTEGER) > 0 AND ${day} IS NOT NULL`)
      .catch(() => { /* a fresh install does not have every table */ });
  }
}

/** Records the signed-in character once the request has succeeded. */
function recordActivity(req, res, next) {
  res.on('finish', () => {
    if (!req.characterId || res.statusCode >= 400) return;
    dbRun("INSERT OR IGNORE INTO character_activity (character_id, day) VALUES (?, date('now'))", [req.characterId])
      .catch((e) => logger.warn('Usage count not recorded:', e.message));
  });
  next();
}

const DAYS = 30;
const back = (days) => `date('now', '-${days - 1} days')`;

/** Totals only: no character ids leave this module. */
async function usageStats() {
  const active = (days) => `(SELECT COUNT(DISTINCT character_id) FROM character_activity WHERE day >= ${back(days)})`;
  const totals = await dbGet(`SELECT
    (SELECT COUNT(DISTINCT character_id) FROM character_activity) AS total,
    ${active(1)} AS active1, ${active(7)} AS active7, ${active(DAYS)} AS active30,
    (SELECT COUNT(*) FROM (SELECT MIN(day) AS first FROM character_activity GROUP BY character_id)
      WHERE first >= ${back(DAYS)}) AS new30`);
  const days = await dbAll(`WITH RECURSIVE d(day) AS (
      SELECT ${back(DAYS)} UNION ALL SELECT date(day, '+1 day') FROM d WHERE day < date('now'))
    SELECT d.day AS day, COUNT(a.character_id) AS active
    FROM d LEFT JOIN character_activity a ON a.day = d.day GROUP BY d.day ORDER BY d.day`);
  return { ...totals, days };
}

module.exports = { initActivity, recordActivity, usageStats };
