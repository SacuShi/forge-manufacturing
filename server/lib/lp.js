'use strict';
// Loyalty points: a character's balances and what an offer is worth. Shared by the LP Store tab and the AI advisor.

const { dbAll } = require('./db');
const { esiFetch } = require('./esi');

/** The character's LP with each NPC corporation, largest first. A failed ESI call returns its status and body. */
async function lpBalances(characterId, eveToken) {
  const res = await esiFetch(`https://esi.evetech.net/v1/characters/${characterId}/loyalty/points/`,
    { headers: { Authorization: `Bearer ${eveToken}` } });
  if (!res.ok) return { ok: false, status: res.status, text: await res.text() };
  const points = (await res.json()).filter((p) => p.loyalty_points > 0);
  const ids = points.map((p) => p.corporation_id);
  const rows = ids.length
    ? await dbAll(`SELECT corp_id, corp_name, faction_id, faction_name FROM npc_corporations WHERE corp_id IN (${ids.map(() => '?').join(',')})`, ids)
    : [];
  const corps = new Map(rows.map((r) => [r.corp_id, r]));
  const balances = points
    .map((p) => {
      const c = corps.get(p.corporation_id) || {};
      return {
        corp_id: p.corporation_id, corp_name: c.corp_name || `Corp ${p.corporation_id}`,
        faction_id: c.faction_id || null, faction_name: c.faction_name || null, lp: p.loyalty_points,
      };
    })
    .sort((a, b) => b.lp - a.lp);
  return { ok: true, balances };
}

/**
 * One offer sold into buy orders, after sales tax. A required item nobody sells has an UNKNOWN cost (never 0):
 * the offer is flagged req_unpriced, and its net figures must not be shown or ranked.
 * `getPrice(typeId)` returns { buy, sell }, 0 where there is no order.
 */
function valueOffer(offer, reqs, getPrice, transactionTaxRate) {
  const revenue = getPrice(offer.type_id).buy * offer.quantity * (1 - transactionTaxRate);
  let reqCost = 0;
  let reqUnpriced = false;
  const requiredItems = reqs.map((r) => {
    const p = getPrice(r.req_type_id);
    if (!(p.sell > 0)) reqUnpriced = true;
    const cost = p.sell * r.quantity;
    reqCost += cost;
    return { type_id: r.req_type_id, name: r.req_name || `Item ${r.req_type_id}`, quantity: r.quantity, unit_price: p.sell, total_cost: cost };
  });
  const netIsk = revenue - offer.isk_cost - reqCost;
  return {
    revenue, required_items: requiredItems, req_cost: reqCost, req_unpriced: reqUnpriced,
    net_isk: netIsk, isk_per_lp: offer.lp_cost > 0 ? netIsk / offer.lp_cost : 0,
  };
}

/** The required items of the given offers, keyed "corpId:offerId". */
async function requiredItemsByOffer(offers) {
  const ids = [...new Set(offers.map((o) => o.offer_id))];
  const map = new Map();
  for (let i = 0; i < ids.length; i += 900) {   // under SQLite's parameter limit
    const chunk = ids.slice(i, i + 900);
    const rows = await dbAll(`
      SELECT lori.offer_id, lori.corp_id, lori.req_type_id, lori.quantity, i.name AS req_name
        FROM lp_offer_required_items lori
        LEFT JOIN items i ON i.type_id = lori.req_type_id
       WHERE lori.offer_id IN (${chunk.map(() => '?').join(',')})`, chunk);
    for (const r of rows) {
      const key = `${r.corp_id}:${r.offer_id}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(r);
    }
  }
  return map;
}

module.exports = { lpBalances, valueOffer, requiredItemsByOffer };
