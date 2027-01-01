'use strict';
// AI advisor tools: the pilot's own jobs, orders, loyalty points and planets.
const { buildPiSummary } = require('../pi-colony');
const { getCached } = require('../cache');
const IM = require('../industry-math');

module.exports = (deps) => {
  const { dbAll, dbGet, esiFetch, hubBooks, selfFetch } = deps;
  return {
    async get_active_jobs(toolUse, { jobs }) {
      let toolResult;
      do { // "break" leaves the tool with whatever result it has set
          const actFilter = toolUse.input.activityFilter || 'all';
          // Session jobs use the browser's ActiveJob shape (activityId, name, quantity); raw ESI jobs activity_id/runs.
          const activityIds = { manufacturing: [1], reaction: [9, 11], invention: [8], research: [3,4], copying: [5] };
          const allowedIds = activityIds[actFilter];
          const filteredJobs = allowedIds
            ? jobs.filter(j => allowedIds.includes(IM.jobActivityId(j)))
            : jobs;
          toolResult = {
            total: filteredJobs.length,
            jobs: filteredJobs.map(j => {
              const act = IM.jobActivityId(j);
              return {
                product: j.name || j.product_name || `Blueprint #${j.blueprintTypeId ?? j.blueprint_type_id}`,
                activity: IM.activityLabel(act) || `Activity ${act}`,
                runs: j.quantity ?? j.runs,
                status: j.status || 'active',
                ends: j.endDate || j.end_date || null,
                done: j.done,
              };
            }),
            note: 'paused and ready (finished, not yet delivered) jobs still hold their slot until delivered.',
          };
          break;
      } while (false);
      return toolResult;
    },

    async get_my_orders(toolUse, { req }) {
      let toolResult;
      do { // "break" leaves the tool with whatever result it has set
          try {
            const ordersRes = await selfFetch(`/api/trading/character-orders`, {
              headers: { Authorization: req.headers.authorization || '' },
            });
            const ordersData = await ordersRes.json();
            if (ordersData.error) {
              toolResult = { error: ordersData.error };
              break;
            }

            const allOrders   = ordersData.orders || [];
            const undercutOnly = !!toolUse.input.undercutOnly;
            const undercut     = allOrders.filter(o => o.isUndercut);
            const rest         = undercutOnly ? [] : allOrders.filter(o => !o.isUndercut);

            toolResult = {
              total: allOrders.length,
              undercut_count: undercut.length,
              // Undercut orders are the actionable ones — full detail
              undercut: undercut.map(o => ({
                name:        o.name,
                side:        o.is_buy_order ? 'buy' : 'sell',
                my_price:    o.price,
                market_best: o.bookBest,
                undercut_by: Math.round(o.undercutBy * 100) / 100,
              })),
              // Non-undercut orders need no action — one compact line each, not full objects
              other: rest.map(o => `${o.name} (${o.is_buy_order ? 'buy' : 'sell'} @ ${o.price})`),
            };
          } catch (e) {
            toolResult = { error: e.message };
          }
          break;
      } while (false);
      return toolResult;
    },

    async get_lp_balance(toolUse, { characterId, req }) {
      let toolResult;
      do { // "break" leaves the tool with whatever result it has set
          try {
            const eveToken = req.headers.authorization?.replace(/^Bearer\s+/i, '');
            const lpRes = await esiFetch(
              `https://esi.evetech.net/v1/characters/${characterId}/loyalty/points/`,
              { headers: { Authorization: `Bearer ${eveToken}` } }
            );
            if (!lpRes.ok) {
              toolResult = { error: `ESI ${lpRes.status} — player may need to re-login to grant esi-characters.read_loyalty.v1`, balances: [] };
              break;
            }
            const points = await lpRes.json();
            const corpIds = points.map(p => p.corporation_id);
            const corpRows = corpIds.length
              ? await dbAll(`SELECT corp_id, corp_name, faction_id, faction_name FROM npc_corporations WHERE corp_id IN (${corpIds.map(() => '?').join(',')})`, corpIds)
              : [];
            const corpMap = new Map(corpRows.map(r => [r.corp_id, r]));
            const balances = points
              .filter(p => p.loyalty_points > 0)
              .map(p => {
                const c = corpMap.get(p.corporation_id) || {};
                return { corp_id: p.corporation_id, corp_name: c.corp_name || `Corp ${p.corporation_id}`, faction_name: c.faction_name || null, lp: p.loyalty_points };
              })
              .sort((a, b) => b.lp - a.lp);
            toolResult = { balances, total_corps: balances.length };
          } catch (e) { toolResult = { error: e.message }; }
          break;
      } while (false);
      return toolResult;
    },

    async get_lp_store_best(toolUse, { characterId, req }) {
      let toolResult;
      do { // "break" leaves the tool with whatever result it has set
          try {
            const lpCorpName = (toolUse.input.corp_name || '').trim();
            const lpCategory = (toolUse.input.category || '').trim();
            const lpLimit    = Math.min(25, parseInt(toolUse.input.limit || 10, 10));

            // Resolve corp by name, or fall back to player's LP corps from ESI
            let lpCorpIds = null;
            if (lpCorpName) {
              const row = await dbGet(`SELECT corp_id FROM npc_corporations WHERE corp_name LIKE ? LIMIT 1`, [`%${lpCorpName}%`]);
              if (row) lpCorpIds = [row.corp_id];
            }
            if (!lpCorpIds) {
              try {
                const eveToken = req.headers.authorization?.replace(/^Bearer\s+/i, '');
                const lr = await esiFetch(`https://esi.evetech.net/v1/characters/${characterId}/loyalty/points/`, { headers: { Authorization: `Bearer ${eveToken}` } });
                if (lr.ok) {
                  const pts = await lr.json();
                  lpCorpIds = pts.filter(p => p.loyalty_points > 0).map(p => p.corporation_id);
                }
              } catch (_) {}
            }

            const wheres = [], params = [];
            if (lpCorpIds?.length) { wheres.push(`lo.corp_id IN (${lpCorpIds.map(() => '?').join(',')})`); params.push(...lpCorpIds); }
            if (lpCategory)        { wheres.push('i.category_name = ?'); params.push(lpCategory); }
            const lpWhere = wheres.length ? 'WHERE ' + wheres.join(' AND ') : '';

            const lpOffers = await dbAll(`
              SELECT lo.corp_id, lo.offer_id, lo.type_id, lo.quantity, lo.lp_cost, lo.isk_cost,
                     i.name AS item_name, i.category_name, nc.corp_name, nc.faction_name,
                     ihp.avg_30d_volume AS volume
                FROM lp_offers lo
                JOIN npc_corporations nc ON nc.corp_id = lo.corp_id
                LEFT JOIN items i ON i.type_id = lo.type_id
                LEFT JOIN item_history_prices ihp ON ihp.type_id = lo.type_id
                ${lpWhere}
            `, params);

            const jitaBook = hubBooks['jita'];
            const lpResults = [];
            for (const offer of lpOffers) {
              const entry = jitaBook?.get(offer.type_id);
              const jitaBuy = entry?.buy || 0;
              if (!jitaBuy) continue;
              const reqs = await dbAll(`SELECT req_type_id, quantity FROM lp_offer_required_items WHERE offer_id = ? AND corp_id = ?`, [offer.offer_id, offer.corp_id]);
              let reqCost = 0;
              for (const r of reqs) reqCost += ((jitaBook?.get(r.req_type_id)?.sell) || 0) * r.quantity;
              const netIsk   = jitaBuy * offer.quantity - offer.isk_cost - reqCost;
              const iskPerLp = offer.lp_cost > 0 ? netIsk / offer.lp_cost : 0;
              lpResults.push({
                item_name: offer.item_name || `Item ${offer.type_id}`, category: offer.category_name,
                corp_name: offer.corp_name, faction_name: offer.faction_name,
                quantity: offer.quantity, lp_cost: offer.lp_cost,
                isk_cost: Math.round(offer.isk_cost), req_cost: Math.round(reqCost),
                net_isk: Math.round(netIsk), isk_per_lp: Math.round(iskPerLp),
                volume_30d: offer.volume ? Math.round(offer.volume) : null,
              });
            }
            lpResults.sort((a, b) => b.isk_per_lp - a.isk_per_lp);
            toolResult = {
              offers: lpResults.slice(0, lpLimit), total_evaluated: lpResults.length,
              prices_live: !!(jitaBook?.size > 0),
              note: 'isk_per_lp = net ISK after Jita buy revenue minus isk_cost and required item costs, divided by LP cost. Sorted best first.',
            };
          } catch (e) { toolResult = { error: e.message }; }
          break;
      } while (false);
      return toolResult;
    },

    async get_pi_summary(toolUse, { characterId, req }) {
      let toolResult;
      do { // "break" leaves the tool with whatever result it has set
          const piRef = {};
          // PI reference data: planet-type P0 resources + PI schematic recipes from the DB
          try {
            const prRows = await dbAll(
              `SELECT pr.planet_type_name, i.name AS resource_name
               FROM pi_planet_resources pr LEFT JOIN items i ON i.type_id = pr.resource_type_id
               ORDER BY pr.planet_type_name, i.name`
            );
            if (prRows.length) {
              const byPlanet = {};
              for (const r of prRows) (byPlanet[r.planet_type_name] || (byPlanet[r.planet_type_name] = [])).push(r.resource_name || 'unknown');
              piRef.planet_p0_resources = byPlanet;
            }
            const rcRows = await dbAll(
              `SELECT s.product_type_id, ip.name AS product, ip.pi_tier AS pTier,
                      s.product_quantity, s.cycle_time,
                      sm.material_type_id, im.name AS material, sm.quantity
               FROM pi_schematics s
               JOIN pi_schematic_materials sm ON sm.schematic_id = s.schematic_id
               LEFT JOIN items ip ON ip.type_id = s.product_type_id
               LEFT JOIN items im ON im.type_id = sm.material_type_id
               ORDER BY ip.pi_tier, ip.name`
            );
            if (rcRows.length) {
              const recipes = {};
              for (const r of rcRows) {
                const k = r.product_type_id;
                if (!recipes[k]) recipes[k] = { product: r.product || `Type ${k}`, tier: 'P' + (r.pTier || '?'), output_qty: r.product_quantity, cycle_minutes: r.cycle_time / 60, inputs: [] };
                recipes[k].inputs.push({ material: r.material || `Type ${r.material_type_id}`, qty: r.quantity });
              }
              // "P2 Coolant: 5 per 60 min from 40 Water + 40 Electrolytes"
              piRef.pi_recipes = Object.values(recipes).map((x) =>
                `${x.tier} ${x.product}: ${x.output_qty} per ${x.cycle_minutes} min from ${x.inputs.map((i) => `${i.qty} ${i.material}`).join(' + ')}`);
            }
          } catch (_) { /* non-critical enrichment */ }

          // Optional: system planet type lookup
          const sysName = (toolUse.input.system_name || '').trim();
          if (sysName) {
            try {
              const sysRow = await dbGet(
                `SELECT system_id, name, security_status FROM sde_systems WHERE LOWER(name) = LOWER(?)`, [sysName]
              );
              if (sysRow) {
                const planets = await dbAll(
                  `SELECT planet_index, planet_type_name FROM sde_planets WHERE system_id = ? ORDER BY planet_index`, [sysRow.system_id]
                );
                piRef.system_planets = {
                  system: sysRow.name,
                  security: sysRow.security_status,
                  planets: planets.map(p => ({ index: p.planet_index, type: p.planet_type_name }))
                };
              } else {
                piRef.system_planets = { error: `System "${sysName}" not found in SDE data.` };
              }
            } catch (_) { /* non-critical */ }
          }

          try {
            const eveToken = req.headers.authorization?.replace(/^Bearer\s+/i, '');
            const piRes = await selfFetch(`/api/pi/colonies?characterId=${characterId}`, {
              headers: { Authorization: `Bearer ${eveToken}` }
            });
            // Never JSON-parse an error page: a non-200 or non-JSON reply becomes a plain tool error.
            const piType = piRes.headers?.get?.('content-type') || '';
            if (!piRes.ok || !piType.includes('application/json')) {
              toolResult = { error: `PI colony data unavailable (HTTP ${piRes.status})`, note: 'PI data may require a re-login if the planets ESI scope was recently granted. Tell the player you could not read their colonies; do not guess their setup.', ...piRef };
              break;
            }
            const piData = await piRes.json();
            if (!(piData.colonies || []).length) { toolResult = { summary: 'No active PI colonies found.', planets: [], ...piRef }; break; }

            // Max colonies = 1 + Interplanetary Consolidation (skill 2495) level, when the session has skills.
            const sessSkills = getCached(`session:${characterId}`)?.skills;
            const icSkill    = Array.isArray(sessSkills) ? sessSkills.find(s => s.skill_id === 2495) : undefined;
            const maxColonies = Array.isArray(sessSkills) ? 1 + (icSkill?.active_skill_level || 0) : null;

            toolResult = buildPiSummary(piData, { maxColonies });
            toolResult.note += ' If the player harvests a material themselves they avoid buying it at market price — factor this into manufacturing cost calculations.';
            Object.assign(toolResult, piRef);
          } catch (e) { toolResult = { error: e.message, note: 'PI data may require a re-login if ESI scope was recently granted.', ...piRef }; }
          break;
      } while (false);
      return toolResult;
    },
  };
};
