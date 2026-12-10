'use strict';
// PI Planner saved plans: up to 3 per character. Only what the player typed in is stored (region, targets, colony
// slots, mode) — the plan itself is worked out again when opened, so it always reflects current game data.

const router = require('express').Router();
const logger = require('../lib/logger');
const security = require('../forge-security');
const { dbRun, dbAll } = require('../lib/db');

const MAX_PLANS = 3;
const MAX_TARGETS = 50;
const MODES = ['efficient', 'balanced', 'volume'];

const isId = (n) => Number.isInteger(n) && n > 0;

/** Returns the cleaned plan, or a string saying what is wrong with the request. */
function parsePlan(body) {
  const slot = body?.slot;
  if (!isId(slot) || slot > MAX_PLANS) return `slot must be 1 to ${MAX_PLANS}`;
  if (!isId(body.regionId)) return 'regionId is required';
  if (!Array.isArray(body.targets) || !body.targets.length || body.targets.length > MAX_TARGETS) {
    return `between 1 and ${MAX_TARGETS} targets are required`;
  }
  const targets = [];
  for (const t of body.targets) {
    if (!isId(t?.type_id) || typeof t.name !== 'string') return 'each target needs a type_id and a name';
    targets.push({
      type_id: t.type_id,
      name: t.name.slice(0, 120),
      pi_tier: Number.isInteger(t.pi_tier) ? t.pi_tier : null,
    });
  }
  const colonySlots = Math.max(1, Math.min(200, parseInt(body.colonySlots, 10) || 36));
  const mode = MODES.includes(body.mode) ? body.mode : 'efficient';
  return { slot, regionId: body.regionId, targets, colonySlots, mode };
}

const guard = [security.apiLimiter, security.verifyEveToken];

async function sendPlans(req, res) {
  const rows = await dbAll(
    `SELECT slot, region_id, targets, colony_slots, mode, updated_at
       FROM pi_saved_plans WHERE character_id = ? ORDER BY slot`,
    [req.characterId]
  );
  res.json({
    characterId: req.characterId,
    characterName: req.eveCharacter?.characterName ?? null,
    plans: rows.map((p) => ({
      slot: p.slot,
      regionId: p.region_id,
      targets: JSON.parse(p.targets),
      colonySlots: p.colony_slots,
      mode: p.mode,
      updatedAt: p.updated_at,
    })),
  });
}

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    logger.error('PI saved plans error:', err.message);
    res.status(500).json({ error: 'Could not load or save your PI plans' });
  }
};

router.get('/api/pi-planner/saved', ...guard, handle(sendPlans));

router.post('/api/pi-planner/saved', ...guard, handle(async (req, res) => {
  const plan = parsePlan(req.body);
  if (typeof plan === 'string') return res.status(400).json({ error: plan });
  await dbRun(
    `INSERT INTO pi_saved_plans (character_id, slot, region_id, targets, colony_slots, mode, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(character_id, slot) DO UPDATE SET region_id=excluded.region_id, targets=excluded.targets,
       colony_slots=excluded.colony_slots, mode=excluded.mode, updated_at=excluded.updated_at`,
    [req.characterId, plan.slot, plan.regionId, JSON.stringify(plan.targets), plan.colonySlots, plan.mode,
      new Date().toISOString()]
  );
  await sendPlans(req, res);
}));

// POST, not DELETE: the app's API client only does GET and POST.
router.post('/api/pi-planner/saved/delete', ...guard, handle(async (req, res) => {
  await dbRun('DELETE FROM pi_saved_plans WHERE character_id = ? AND slot = ?', [req.characterId, req.body?.slot ?? null]);
  await sendPlans(req, res);
}));

module.exports = router;
