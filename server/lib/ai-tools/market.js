'use strict';
// AI advisor tools: prices, profit lists and trading.
const { buildTopProfitableQuery, orderFor } = require('../profit-query');
const { getCharacterSession, hubFeeRates, defaultHubTaxRate } = require('../character-session');
const { HUB_CONFIG } = require('../hubs');
const { queryInterHubArb } = require('../inter-hub');
const MINE = require('../ai-my-blueprints');

module.exports = (deps) => {
  const { REGIONS, VALID_REGIONS, dbAll, dbGet, getItemPricesAllRegions, hubBooks, ensureHubPollerRunning, AI_PRICE_SOURCE_NOTE, factorsFor, withMine, selfFetch, KS_REGION, KS_DENIED, keepstarAccess, visibleRows } = deps;
  return {
    async get_price(toolUse) {
      let toolResult;
      do { // "break" leaves the tool with whatever result it has set
          const priceRes = await selfFetch(`/api/get-price`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ itemName: toolUse.input.itemName })
          });
          toolResult = await priceRes.json();
          break;
      } while (false);
      return toolResult;
    },

    async get_precomputed(toolUse, { characterId, req, blueprints, buildIds, AI_MINE_NOTE }) {
      let toolResult;
      do { // "break" leaves the tool with whatever result it has set
          try {
            const pcSort         = toolUse.input.sort || 'profit';
            const pcLimit        = Math.min(toolUse.input.limit || 20, 100);
            const pcMinProfit    = toolUse.input.minProfit || 0;
            const pcSearch       = toolUse.input.search;
            const pcIncludeRisky = toolUse.input.includeRisky || false;
            const pcActivity     = toolUse.input.activityType || 'all';
            const pcGroupByHub   = toolUse.input.groupByHub === true;

            // ── groupByHub: top-3 per hub + bestOverall in one query ───────────
            if (pcGroupByHub && !pcSearch) {
              const activityFilter = pcActivity === 'reaction'
                ? "AND COALESCE(activity_id,1) = 9"
                : pcActivity === 'manufacturing'
                ? "AND COALESCE(activity_id,1) = 1"
                : '';
              const riskyFilter = pcIncludeRisky ? '' : `
                AND (liquidity_risk IS NULL OR liquidity_risk = '' OR liquidity_risk = 'low_volume')`;

              const allowedSorts = {
                profit:      'profit DESC',
                margin:      'profit_margin DESC',
                isk_per_hour:'isk_per_hour DESC'
              };
              const pcOrder = allowedSorts[pcSort] || allowedSorts.profit;
              const [sortCol] = pcOrder.split(' ');

              const allRows = await dbAll(`
                WITH ranked AS (
                  SELECT region_id, product_name, product_id,
                         material_cost, sell_price, profit, profit_margin,
                         isk_per_hour, avg_daily_volume, liquidity_risk, price_source,
                         COALESCE(activity_id,1) AS activity_id,
                         ROW_NUMBER() OVER (PARTITION BY region_id ORDER BY ${pcOrder}) AS rn
                  FROM precomputed_profits
                  WHERE profit > ? AND sell_price > 0
                    ${activityFilter} ${riskyFilter}
                )
                SELECT * FROM ranked WHERE rn <= 3
              `, [pcMinProfit]);

              // Group into per-hub summaries
              const hubMap = {};
              for (const row of await visibleRows(allRows, 'region_id', req)) {
                const rid = row.region_id;
                if (!hubMap[rid]) hubMap[rid] = { hub: REGIONS[rid]?.hub || `Region ${rid}`, regionId: rid, top3: [] };
                hubMap[rid].top3.push({
                  product_name:    row.product_name,
                  product_id:      row.product_id,
                  profit:          row.profit,
                  profit_margin:   parseFloat((row.profit_margin ?? 0).toFixed(1)),
                  isk_per_hour:    row.isk_per_hour,
                  avg_daily_volume:row.avg_daily_volume,
                  sell_price:      row.sell_price,
                  activity_id:     row.activity_id,
                  price_source:    row.price_source,
                });
              }

              const hubSummaries = Object.values(hubMap);
              const hubOwned = await MINE.ownedByProduct(blueprints, dbAll);
              for (const hub of hubSummaries) {
                hub.top3 = await withMine(hub.top3, { characterId, owned: hubOwned, regionId: hub.regionId, sortCol, buildIds, choices: { implants: req.body?.implants, decryptor_type: req.body?.decryptor_type } });
              }

              // bestOverall: #1 item across all hubs by the requested sort column
              let bestRow = null;
              for (const hub of hubSummaries) {
                const candidate = hub.top3[0];
                if (!candidate) continue;
                if (!bestRow || candidate[sortCol] > bestRow[sortCol]) {
                  bestRow = { ...candidate, hub: hub.hub, regionId: hub.regionId };
                }
              }

              toolResult = {
                hubSummaries,
                bestOverall: bestRow,
                sort: pcSort,
                source: 'precomputed',
                note: 'top3 per hub ranked by ' + pcSort + '. bestOverall is the single best item across all hubs. ' + AI_PRICE_SOURCE_NOTE + AI_MINE_NOTE
              };
              break;
            }
            // ── end groupByHub ──────────────────────────────────────────────────

            // Allow AI to query a specific hub; default Jita
            const pcRegionId     = VALID_REGIONS.includes(toolUse.input.regionId)
                                   ? toolUse.input.regionId
                                   : 10000002;
            if (pcRegionId === KS_REGION && await keepstarAccess(req) !== true) { toolResult = { error: KS_DENIED, results: [] }; break; }
            const pcHubName      = REGIONS[pcRegionId]?.hub || 'Jita';

            const { sql: pcSql, params: pcParams } = buildTopProfitableQuery({
              regionId:     pcRegionId,
              minProfit:    pcMinProfit,
              includeRisky: pcIncludeRisky,
              orderClause:  orderFor(pcSort),
              search:       pcSearch ? pcSearch.replace(/[^a-zA-Z0-9 '\-]/g, '').substring(0, 50) : undefined,
              activity:     pcActivity,
              limit:        pcLimit,
            });
            const pcResults = (await dbAll(pcSql, pcParams)).map((r) => ({
              product_id: r.product_id, product_name: r.product_name, material_cost: r.material_cost,
              sell_price: r.sell_price, profit: r.profit, profit_margin: r.profit_margin,
              isk_per_hour: r.isk_per_hour, avg_daily_volume: r.avg_daily_volume,
              liquidity_risk: r.liquidity_risk, activity_id: r.activity_id, price_source: r.price_source,
            }));

            const mineResults = await withMine(pcResults, {
              characterId, owned: await MINE.ownedByProduct(blueprints, dbAll), regionId: pcRegionId, buildIds, choices: { implants: req.body?.implants, decryptor_type: req.body?.decryptor_type },
              sortCol: pcSort === 'margin' ? 'profit_margin' : pcSort === 'isk_per_hour' ? 'isk_per_hour' : 'profit',
            });

            toolResult = {
              results: mineResults,
              count: mineResults.length,
              sort: pcSort,
              hub: pcHubName,
              regionId: pcRegionId,
              source: 'precomputed',
              note: AI_PRICE_SOURCE_NOTE + AI_MINE_NOTE,
            };
          } catch (pcErr) {
            toolResult = { error: pcErr.message, results: [] };
          }
          break;
      } while (false);
      return toolResult;
    },

    async compare_markets(toolUse, { characterId, req, blueprints, buildIds, AI_MINE_NOTE }) {
      let toolResult;
      do { // "break" leaves the tool with whatever result it has set
          try {
            const cmQuery = (toolUse.input.query || '').replace(/[^a-zA-Z0-9 '\-]/g, '').substring(0, 80);
            if (!cmQuery) {
              toolResult = { error: 'query parameter is required' };
              break;
            }

            // All strategy values are pre-computed — simple lookup, no JOIN or arithmetic.
            const allStrategyRows = await dbAll(`
              SELECT
                sell_region_id, product_id, product_name,
                product_qty, sell_price, buy_price, build_time, avg_daily_volume,
                local_mat_cost, local_profit, local_margin, local_isk_per_hour,
                jita_mat_cost,  jita_profit,  jita_margin,  jita_isk_per_hour
              FROM precomputed_strategies
              WHERE product_name LIKE ?
              ORDER BY sell_region_id
            `, [`%${cmQuery}%`]);
            const rows = await visibleRows(allStrategyRows, 'sell_region_id', req);

            if (!rows.length) {
              toolResult = { error: `No precomputed data found for "${cmQuery}". Try a shorter or different name.` };
              break;
            }

            // Group by product (query might match multiple items)
            const byProduct = {};
            for (const row of rows) {
              const key = row.product_id;
              if (!byProduct[key]) byProduct[key] = { product_name: row.product_name, hubs: [] };
              byProduct[key].hubs.push({
                hub:         REGIONS[row.sell_region_id]?.hub || `Region ${row.sell_region_id}`,
                regionId:    row.sell_region_id,
                sellPrice:   row.sell_price,
                productQty:  row.product_qty,
                avgDailyVol: row.avg_daily_volume,
                localMaterials: {
                  materialCost: row.local_mat_cost,
                  profit:       row.local_profit,
                  margin:       parseFloat((row.local_margin ?? 0).toFixed(1)),
                  iskPerHour:   row.local_isk_per_hour,
                },
                jitaMaterials: {
                  materialCost: row.jita_mat_cost,
                  profit:       row.jita_profit,
                  margin:       parseFloat((row.jita_margin ?? 0).toFixed(1)),
                  iskPerHour:   row.jita_isk_per_hour,
                },
              });
            }

            // Find best hub per strategy for each product
            const products = Object.values(byProduct).slice(0, 3);
            const cmOwned = await MINE.ownedByProduct(blueprints, dbAll);
            for (const [productId, prod] of Object.entries(byProduct).slice(0, 3)) {
              const mine = cmOwned.get(Number(productId));
              // Material savings barely differ between hubs, so they are worked out once, at Jita prices.
              const f = (mine || buildIds.length > 0) ? await factorsFor(characterId, Number(productId), mine || { me: 0, te: 0 }, 10000002, buildIds) : null;
              if (f && (mine || f.built?.length)) {
                prod.hubs = prod.hubs.map(h => ({
                  ...h,
                  localMaterials: MINE.applyToStrategy(h.localMaterials, f),
                  jitaMaterials:  MINE.applyToStrategy(h.jitaMaterials, f),
                }));
                if (mine) prod.your_blueprint = mine;
                if (f.built?.length) prod.your_build_choices = await MINE.builtNames(f.built, dbAll);
              }
              const bestJita  = prod.hubs.reduce((b, h) => h.jitaMaterials.profit  > b.jitaMaterials.profit  ? h : b, prod.hubs[0]);
              const bestLocal = prod.hubs.reduce((b, h) => h.localMaterials.profit > b.localMaterials.profit ? h : b, prod.hubs[0]);
              prod.recommendation = {
                bestJitaMaterialsStrategy: {
                  sellHub:    bestJita.hub,
                  profit:     bestJita.jitaMaterials.profit,
                  margin:     bestJita.jitaMaterials.margin,
                  iskPerHour: bestJita.jitaMaterials.iskPerHour,
                  summary:    `Buy materials in Jita, sell in ${bestJita.hub} — ${bestJita.jitaMaterials.margin.toFixed(1)}% margin`,
                },
                bestLocalStrategy: {
                  sellHub:    bestLocal.hub,
                  profit:     bestLocal.localMaterials.profit,
                  margin:     bestLocal.localMaterials.margin,
                  iskPerHour: bestLocal.localMaterials.iskPerHour,
                  summary:    `Buy and sell locally in ${bestLocal.hub} — ${bestLocal.localMaterials.margin.toFixed(1)}% margin`,
                },
              };
            }

            toolResult = {
              query: cmQuery,
              note: 'local_materials = buy and sell at same hub. jita_materials = buy inputs at Jita, sell finished goods at listed hub.' + AI_MINE_NOTE,
              products,
            };

            // Append haul context so AI can mention freight in recommendations
            try {
              const haulRows = await dbAll(
                `SELECT haul_enabled, leg1_haul_rate, leg2_haul_rate,
                        leg1_method, leg2_method, leg1_service_label, leg2_service_label
                 FROM character_industry_settings WHERE character_id = ?`, [characterId]
              );
              if (haulRows.length && haulRows[0].haul_enabled) {
                const s = haulRows[0];
                toolResult.haul_context = {
                  enabled: true,
                  note: 'Profits shown do NOT include haulage. Your configured haul cost will reduce actual profit.',
                  leg1: { method: s.leg1_method, rate: s.leg1_haul_rate, label: s.leg1_service_label },
                  leg2: { method: s.leg2_method, rate: s.leg2_haul_rate, label: s.leg2_service_label },
                };
              }
            } catch (_) { /* non-critical */ }
          } catch (cmErr) {
            toolResult = { error: cmErr.message };
          }
          break;
      } while (false);
      return toolResult;
    },

    async get_price_comparison(toolUse, { req }) {
      let toolResult;
      do { // "break" leaves the tool with whatever result it has set
          try {
            const itemName = (toolUse.input.item_name || '').trim();
            if (!itemName) {
              toolResult = { error: 'item_name is required' };
              break;
            }

            // Case-insensitive exact lookup first, then partial match
            let item = await dbGet(
              'SELECT type_id, name FROM items WHERE LOWER(name) = LOWER(?)',
              [itemName]
            );
            if (!item) {
              // Try partial match for common shorthand (e.g. "Trit" → "Tritanium")
              item = await dbGet(
                'SELECT type_id, name FROM items WHERE LOWER(name) LIKE LOWER(?) LIMIT 1',
                [`%${itemName}%`]
              );
            }

            if (!item) {
              toolResult = { error: `Item "${itemName}" not found. Check spelling or try a more specific name.` };
              break;
            }

            const priceData = await visibleRows(await getItemPricesAllRegions(item.type_id), 'region_id', req);

            if (priceData.length === 0) {
              toolResult = { error: `No live price data found for ${item.name} across any hub. It may not be actively traded.` };
              break;
            }

            // Sort: cheapest sell price first (best place to buy), highest buy price first (best place to sell)
            const bySellPrice = [...priceData].sort((a, b) => a.sell_price - b.sell_price);
            const byBuyPrice  = [...priceData].sort((a, b) => b.buy_price  - a.buy_price);

            const bestToBuyAt  = bySellPrice[0];   // lowest ask = cheapest to buy from
            const bestToSellAt = byBuyPrice[0];    // highest bid = best place to sell into

            const arbitrage = bestToSellAt.buy_price - bestToBuyAt.sell_price;

            toolResult = {
              item_name:   item.name,
              type_id:     item.type_id,
              note:        'buy_price = highest buy order (what you sell into). sell_price = lowest sell order (what you buy from).',
              all_hubs:    priceData,
              cheapest_to_buy_from: {
                hub:        bestToBuyAt.hub_name,
                sell_price: bestToBuyAt.sell_price,
                summary:    `Buy in ${bestToBuyAt.hub_name} at ${bestToBuyAt.sell_price.toLocaleString()} ISK`,
              },
              best_to_sell_into: {
                hub:       bestToSellAt.hub_name,
                buy_price: bestToSellAt.buy_price,
                summary:   `Sell in ${bestToSellAt.hub_name} at ${bestToSellAt.buy_price.toLocaleString()} ISK`,
              },
              arbitrage_opportunity: arbitrage > 0
                ? `Buy in ${bestToBuyAt.hub_name} (${bestToBuyAt.sell_price.toLocaleString()} ISK), sell in ${bestToSellAt.hub_name} (${bestToSellAt.buy_price.toLocaleString()} ISK) = +${arbitrage.toLocaleString()} ISK/unit margin`
                : 'No profitable arbitrage between hubs at current prices.',
            };
          } catch (pcErr) {
            toolResult = { error: pcErr.message };
          }
          break;
      } while (false);
      return toolResult;
    },

    async get_inter_hub_arb(toolUse, { characterId, req }) {
      let toolResult;
      do { // "break" leaves the tool with whatever result it has set
          try {
            const HUB_NAME_TO_REGION = {};
            for (const [rid, { hub: name }] of Object.entries(REGIONS)) {
              HUB_NAME_TO_REGION[name.toLowerCase()] = parseInt(rid, 10);
            }
            // Also allow partial (e.g. "jita" → 10000002, "c-j6mt" → 10099000)
            const resolveHub = (str) => {
              if (!str) return null;
              const lower = str.toLowerCase().trim();
              for (const [name, rid] of Object.entries(HUB_NAME_TO_REGION)) {
                if (name.toLowerCase().includes(lower) || lower.includes(name.toLowerCase().split(' ')[0])) return rid;
              }
              return null;
            };

            const iaBuyHub  = resolveHub(toolUse.input.buy_hub)  || 10000002;
            const iaSellHub = resolveHub(toolUse.input.sell_hub) || 10000043;
            const iaMinMargin = parseFloat(toolUse.input.min_margin ?? 5);
            if ([iaBuyHub, iaSellHub].includes(KS_REGION) && await keepstarAccess(req) !== true) { toolResult = { error: KS_DENIED }; break; }
            const iaSortBy  = toolUse.input.sort_by || 'est_daily_profit';
            const iaLimit   = Math.min(50, parseInt(toolUse.input.limit || 20, 10));

            // Same query as the Inter-Hub tab (lib/inter-hub.js), at this pilot's own sales tax
            const { skillMap: iaSkills, standings: iaStandings } = getCharacterSession(characterId);
            const iaTax = Object.keys(iaSkills).length > 0
              ? hubFeeRates(iaSkills, iaStandings, iaSellHub).transactionTaxRate
              : defaultHubTaxRate(iaSellHub);
            const iaRows = await queryInterHubArb({
              buyHub: iaBuyHub, sellHub: iaSellHub, taxRate: iaTax, minMargin: iaMinMargin, sortBy: iaSortBy, limit: iaLimit,
            }, dbAll);

            toolResult = {
              buy_hub:   REGIONS[iaBuyHub]?.hub  || `Region ${iaBuyHub}`,
              sell_hub:  REGIONS[iaSellHub]?.hub || `Region ${iaSellHub}`,
              min_margin: iaMinMargin,
              sort_by:   iaSortBy,
              count:     iaRows.length,
              sales_tax_pct: parseFloat((iaTax * 100).toFixed(3)),
              note:      'buy_at = lowest live sell order at source. sell_into = highest buy order at destination. net_profit already deducts the sales tax this pilot pays (sales_tax_pct; filling a buy order has no broker fee). Hauling cost not included.',
              results:   iaRows.map(r => ({
                name:            r.product_name,
                buy_at:          Math.round(r.buy_at),
                sell_into:       Math.round(r.sell_into),
                net_profit:      Math.round(r.net_profit),
                net_margin_pct:  parseFloat((r.net_margin_pct ?? 0).toFixed(1)),
                volume_m3:       r.volume_m3,
                isk_per_m3:      r.isk_per_m3 ? Math.round(r.isk_per_m3) : null,
                avg_daily_volume: r.avg_daily_volume ? Math.round(r.avg_daily_volume) : null,
                est_daily_profit: r.est_daily_profit ? Math.round(r.est_daily_profit) : null,
              })),
            };
          } catch (iaErr) {
            toolResult = { error: iaErr.message };
          }
          break;
      } while (false);
      return toolResult;
    },

    async get_station_trading_scan(toolUse, { characterId, req }) {
      let toolResult;
      do { // "break" leaves the tool with whatever result it has set
          try {
            const stMinMargin  = parseFloat(toolUse.input.min_margin_pct ?? 5);
            const stMinVolume  = parseInt(toolUse.input.min_volume ?? 20, 10);
            const stLimit      = Math.min(40, parseInt(toolUse.input.limit ?? 15, 10));
            const asked = String(toolUse.input.hub || 'jita').toLowerCase().replace(/[^a-z0-9]/g, '');
            const stHub = asked === 'cj6mt' ? 'keepstar' : asked;
            const stCfg = HUB_CONFIG[stHub];
            if (!stCfg) { toolResult = { error: `Unknown hub "${toolUse.input.hub}". Use one of: ${Object.keys(HUB_CONFIG).join(', ')}.` }; break; }
            if (stCfg.isStructure) {
              // Same rule as the app: the Keepstar market is only shown to pilots who can dock there.
              const access = await keepstarAccess(req);
              if (access === null) { toolResult = { error: 'Could not check docking access — try again shortly.' }; break; }
              if (!access) { toolResult = { error: 'This pilot has no docking access to that market.' }; break; }
            }
            ensureHubPollerRunning?.(stHub);
            const stBook = hubBooks[stHub];
            if (!stBook?.size) { toolResult = { error: `${stCfg.name} price book is still loading — try again in a minute.` }; break; }

            // Volume must be the chosen hub's own: Jita's lives in item_history_prices, the others in hub_history_prices.
            const isJita = stHub === 'jita';
            const stRows = await dbAll(`
              SELECT i.type_id, i.name, h.avg_30d_volume
                FROM items i
                JOIN ${isJita ? 'item_history_prices' : 'hub_history_prices'} h ON h.type_id = i.type_id
               WHERE h.avg_30d_volume >= ?
                 AND i.name IS NOT NULL${isJita ? '' : ' AND h.region_id = ?'}
            `, isJita ? [stMinVolume] : [stMinVolume, stCfg.regionId]);

            const stResults = [];
            for (const row of stRows) {
              const entry = stBook.get(row.type_id);
              if (!entry || !entry.sell || !entry.buy || entry.buy <= 0) continue;
              if (entry.sell > entry.buy * 1000) continue; // 0.01 ISK placeholder buy order, not a real market
              const spread_pct = (entry.sell - entry.buy) / entry.buy * 100;
              if (spread_pct < stMinMargin) continue;
              const gross_per_unit = entry.sell - entry.buy;
              const est_daily_isk  = gross_per_unit * (row.avg_30d_volume || 0);
              stResults.push({
                name: row.name, buy_wall: Math.round(entry.buy), sell_wall: Math.round(entry.sell),
                spread_pct: parseFloat(spread_pct.toFixed(1)),
                gross_per_unit: Math.round(gross_per_unit),
                volume_30d: Math.round(row.avg_30d_volume || 0),
                est_daily_isk: Math.round(est_daily_isk),
              });
            }
            stResults.sort((a, b) => b.est_daily_isk - a.est_daily_isk);
            toolResult = {
              results: stResults.slice(0, stLimit), total_found: stResults.length,
              // This pilot's own Jita fees: station trading pays the broker fee on the buy order AND the sell
              // order, plus sales tax on the sale.
              ...(() => {
                const { skillMap: stSkills, standings: stStand } = getCharacterSession(characterId);
                const fr = hubFeeRates(stSkills, stStand, stCfg.regionId);
                const known = Object.keys(stSkills).length > 0;
                return {
                  hub: stCfg.name,
                  broker_fee_pct: parseFloat((fr.brokerFeeRate * 100).toFixed(2)),
                  sales_tax_pct:  parseFloat((fr.transactionTaxRate * 100).toFixed(3)),
                  fees_from: known ? 'this pilot’s skills and standings' : 'no skills loaded (worst case)',
                };
              })(),
              note: 'buy_wall/sell_wall = best live orders at this hub. volume_30d is this hub\'s own traded volume; items with none recorded there are left out, so an empty list means FORGE has no volume data for it yet. spread_pct = (sell−buy)/buy. Gross only — net per unit = sell × (1 − broker_fee − sales_tax) − buy × (1 + broker_fee). est_daily_isk assumes you capture 100% of volume (unrealistic; use as relative ranking).',
            };
          } catch (e) { toolResult = { error: e.message }; }
          break;
      } while (false);
      return toolResult;
    },
  };
};
