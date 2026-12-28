'use strict';
// Refining Setup: where the signed-in character refines (system, structure, rigs) and which of their characters is the
// refiner, plus the yield for one item under that setup. The maths and the rules are in lib/refining.js.

const express = require('express');
const logger = require('../lib/logger');
const security = require('../forge-security');
const { dbGet } = require('../lib/db');
const { clientErrMsg } = require('../lib/http-errors');
const { getCharacterSession } = require('../lib/character-session');
const R = require('../lib/refining');
const { itemFacts } = require('../lib/item-facts');
const { dbAll } = require('../lib/db');

const router = express.Router();

// GET /api/refining-setup — the saved locations and refiner, with the game data the setup page needs (structures, rigs).
router.get('/api/refining-setup', security.apiLimiter, security.verifyEveToken, async (req, res) => {
  try {
    res.set('Cache-Control', 'private, no-store');
    const setup = await R.loadSetup(req.characterId);
    const secOf = async (f) => {
      const s = f.system_id ? await dbGet('SELECT security_status FROM sde_systems WHERE system_id = ?', [f.system_id]) : null;
      return { ...f, system_security: s ? s.security_status : null };
    };
    res.json({
      ...setup,
      facilities: await Promise.all(setup.facilities.map(secOf)),
      structures: R.REFINING_STRUCTURES,
      rigs: R.REFINING_RIGS,
      max_locations: R.MAX_FACILITIES,
    });
  } catch (err) {
    logger.error('Refining setup GET error:', err.message);
    res.status(500).json({ error: clientErrMsg(err) });
  }
});

// POST /api/refining-setup — save the locations and the refiner. Anything the game does not allow is dropped, not kept.
router.post('/api/refining-setup', security.apiLimiter, security.verifyEveToken, async (req, res) => {
  try {
    const body = req.body || {};
    if (body.facilities != null && !Array.isArray(body.facilities)) return res.status(400).json({ error: 'facilities must be a list' });
    const saved = await R.saveSetup(req.characterId, body);
    res.json({ ok: true, ...saved });
  } catch (err) {
    logger.error('Refining setup POST error:', err.message);
    res.status(500).json({ error: clientErrMsg(err) });
  }
});

// GET /api/refining/item/:typeId[?location=name] — the item panel's refining section: yield and what comes out of one batch.
router.get('/api/refining/item/:typeId', security.apiLimiter, security.verifyEveToken, async (req, res) => {
  try {
    res.set('Cache-Control', 'private, no-store');
    const typeId = parseInt(req.params.typeId, 10);
    if (!Number.isSafeInteger(typeId) || typeId <= 0) return res.status(400).json({ error: 'Invalid type id' });
    const facts = await itemFacts(dbAll, { type_id: typeId }, { characterId: req.characterId, getSession: getCharacterSession, location: req.query.location, assumeNpc: true, implant: req.query.implant === undefined ? undefined : Number(req.query.implant) });
    const item = facts.items && facts.items[0];
    if (!item || !item.reprocessing) return res.json({ refinable: false });
    res.json({ refinable: true, name: item.name, m3_each: item.m3_each, reprocess_batch_units: item.reprocess_batch_units, reprocessing: item.reprocessing, compressed_form: item.compressed_form || null, advice: item.advice || null });
  } catch (err) {
    logger.error('Refining item error:', err.message);
    res.status(500).json({ error: clientErrMsg(err) });
  }
});

module.exports = router;
