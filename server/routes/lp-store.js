'use strict';
// Loyalty-point store: a character's LP balance, the NPC corporations' offers and their market value.

const express = require('express');
const logger = require('../lib/logger');
const security = require('../forge-security');
const { dbAll } = require('../lib/db');
const { clientErrMsg } = require('../lib/http-errors');
const { REGIONS, REGION_TO_HUB } = require('../lib/hubs');
const { getCharacterSession, hubFeeRates } = require('../lib/character-session');
const { hubBooks, ensureHubPollerRunning } = require('../lib/hub-pollers');
const { lpBalances, valueOffer, requiredItemsByOffer } = require('../lib/lp');

const router = express.Router();

// ── LP Store endpoints (v1.36.0) ─────────────────────────────────────────

// Character LP balances — requires esi-characters.read_loyalty.v1
router.get('/api/lp-balance', security.apiLimiter, security.verifyEveToken, async (req, res) => {
  try {
    const characterId = req.characterId;
    const eveToken    = req.headers.authorization?.replace(/^Bearer\s+/i, '');
    const result = await lpBalances(characterId, eveToken);
    if (!result.ok) {
      if (result.status === 403 && result.text.includes('scope')) {
        return res.json({ balances: [], scope_missing: true });
      }
      return res.status(result.status).json({ error: `ESI ${result.status}`, balances: [] });
    }
    res.json({ balances: result.balances, scope_missing: false });
  } catch (err) {
    res.status(500).json({ error: clientErrMsg(err), balances: [] });
  }
});

// Factions that have LP store offers (for the faction picker dropdown)
router.get('/api/lp-store/factions', security.apiLimiter, async (req, res) => {
  try {
    const rows = await dbAll(`
      SELECT nc.faction_id, nc.faction_name, COUNT(DISTINCT nc.corp_id) AS corp_count
        FROM npc_corporations nc
       WHERE nc.faction_id IS NOT NULL AND nc.faction_name IS NOT NULL
         AND nc.corp_id IN (SELECT DISTINCT corp_id FROM lp_offers)
       GROUP BY nc.faction_id, nc.faction_name
       ORDER BY nc.faction_name
    `);
    res.json({ factions: rows });
  } catch (err) {
    res.status(500).json({ error: clientErrMsg(err), factions: [] });
  }
});

// Corps within a faction (for the corp sub-filter)
router.get('/api/lp-store/corps', security.apiLimiter, async (req, res) => {
  try {
    const factionId = parseInt(req.query.factionId, 10) || 0;
    const rows = await dbAll(`
      SELECT nc.corp_id, nc.corp_name, COUNT(lo.offer_id) AS offer_count
        FROM npc_corporations nc
        JOIN lp_offers lo ON lo.corp_id = nc.corp_id
       ${factionId ? 'WHERE nc.faction_id = ?' : ''}
       GROUP BY nc.corp_id, nc.corp_name
       ORDER BY nc.corp_name
    `, factionId ? [factionId] : []);
    res.json({ corps: rows });
  } catch (err) {
    res.status(500).json({ error: clientErrMsg(err), corps: [] });
  }
});

// LP store offers — computes ISK/LP using live Jita order book
router.get('/api/lp-store', security.apiLimiter, async (req, res) => {
  try {
    ensureHubPollerRunning('jita');

    const factionId  = parseInt(req.query.factionId, 10) || 0;
    const corpId     = parseInt(req.query.corpId,    10) || 0;
    const limit      = Math.min(1000, parseInt(req.query.limit  || '500', 10));
    const offset     = Math.max(0,    parseInt(req.query.offset || '0',   10));
    const sellRegion = parseInt(req.query.regionId,  10) || 10000002;
    const hubKey     = REGION_TO_HUB[sellRegion] || 'jita';

    const wheres = [];
    const params = [];
    if (corpId) {
      wheres.push('lo.corp_id = ?');        params.push(corpId);
    } else if (factionId) {
      wheres.push('nc.faction_id = ?');     params.push(factionId);
    }
    const where = wheres.length ? 'WHERE ' + wheres.join(' AND ') : '';

    const offers = await dbAll(`
      SELECT lo.corp_id, lo.offer_id, lo.type_id, lo.quantity, lo.lp_cost, lo.isk_cost,
             i.name  AS item_name, i.category_name,
             nc.corp_name, nc.faction_id, nc.faction_name,
             ihp.avg_30d_volume AS volume
        FROM lp_offers lo
        JOIN npc_corporations nc ON nc.corp_id = lo.corp_id
        LEFT JOIN items i ON i.type_id = lo.type_id
        LEFT JOIN item_history_prices ihp ON ihp.type_id = lo.type_id
        ${where}
    `, params);

    if (offers.length === 0) return res.json({ offers: [], total: 0, prices_live: false });

    const reqMap = await requiredItemsByOffer(offers);

    // Live prices from the selected sell hub's order book
    const hubBook    = hubBooks[hubKey];
    const pricesLive = !!(hubBook && hubBook.size > 0);
    const getPrice   = (typeId) => {
      const entry = hubBook?.get(typeId);
      return { sell: entry?.sell || 0, buy: entry?.buy || 0 };
    };
    const hubName    = REGIONS[sellRegion]?.hub || 'Jita';

    // Sales Tax — character-specific if token provided, else worst-case default
    let transactionTaxRate = hubFeeRates({}, {}, sellRegion).transactionTaxRate;
    let sessionCached = false;
    const authHeader = req.headers.authorization;
    if (authHeader) {
      try {
        const { characterId } = await security.extractCharacterFromToken(authHeader);
        const { skillMap, standings } = getCharacterSession(characterId);
        if (Object.keys(skillMap).length > 0) {
          const rates = hubFeeRates(skillMap, standings, sellRegion);
          transactionTaxRate = rates.transactionTaxRate;
          sessionCached = true;
        }
      } catch { /* invalid/expired token — fall back to defaults */ }
    }

    const results = [];
    for (const offer of offers) {
      const value = valueOffer(offer, reqMap.get(`${offer.corp_id}:${offer.offer_id}`) || [], getPrice, transactionTaxRate);
      results.push({
        offer_id:       offer.offer_id,
        corp_id:        offer.corp_id,
        corp_name:      offer.corp_name,
        faction_id:     offer.faction_id,
        faction_name:   offer.faction_name,
        type_id:        offer.type_id,
        item_name:      offer.item_name || `Item ${offer.type_id}`,
        quantity:       offer.quantity,
        lp_cost:        offer.lp_cost,
        isk_cost:       offer.isk_cost,
        jita_buy:       getPrice(offer.type_id).buy,
        ...value,
        volume:         offer.volume || null,
        category_name:  offer.category_name || null,
      });
    }

    results.sort((a, b) => (a.req_unpriced - b.req_unpriced) || (b.isk_per_lp - a.isk_per_lp));

    res.json({ offers: results.slice(offset, offset + limit), total: results.length, prices_live: pricesLive, hub_name: hubName, transaction_tax_rate: transactionTaxRate, session_cached: sessionCached });
  } catch (err) {
    logger.error('LP store error:', err.message);
    res.status(500).json({ error: clientErrMsg(err), offers: [] });
  }
});

module.exports = router;
