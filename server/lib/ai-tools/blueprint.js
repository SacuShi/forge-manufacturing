'use strict';
// AI advisor tools: blueprints and item facts.
const { getCharacterSession } = require('../character-session');
const MINE = require('../ai-my-blueprints');
const { itemFacts } = require('../item-facts');

module.exports = (deps) => {
  const { CORP_BP_USABLE_SQL, dbAll, dbGet, ensureCorpDataFresh, resolveViewerCorpAccess, security, factorsFor, netFor, selfFetch } = deps;

  // A blueprint tool's row with the item panel's True Profit over its price-minus-materials estimate.
  async function withTrueProfit(row, { characterId, req, buildIds }) {
    const net = await netFor(characterId, row.productId, row.your_blueprint, 10000002, buildIds,
      { implants: req.body?.implants, decryptor_type: req.body?.decryptor_type });
    return net ? { ...row, profit: net.profit, profitMargin: net.margin, totalCost: net.material_cost, sellPrice: net.sell_price,
      buildTime: net.total_seconds, isk_per_hour: net.isk_per_hour, net_figures: true } : row;
  }
  return {
    async get_blueprint(toolUse, { characterId, req, blueprints, buildIds, AI_MINE_NOTE }) {
      let toolResult;
      do { // "break" leaves the tool with whatever result it has set
          const bpRes = await selfFetch(`/api/get-blueprint`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ itemName: toolUse.input.itemName })
          });
          toolResult = await bpRes.json();
          const gbMine = (await MINE.ownedByProduct(blueprints, dbAll)).get(toolResult?.productId);
          const gbF = buildIds.length > 0 && toolResult?.productId
            ? await factorsFor(characterId, toolResult.productId, gbMine || { me: 0, te: 0 }, 10000002, buildIds) : null;
          if (gbF?.built?.length) toolResult = MINE.applyBuildChoices(toolResult, gbF, await MINE.builtNames(gbF.built, dbAll));
          else if (gbMine) toolResult = MINE.applyToBlueprint(toolResult, gbMine);
          if (toolResult?.productId) toolResult = { ...await withTrueProfit(toolResult, { characterId, req, buildIds }), how_to_read: AI_MINE_NOTE };
          break;
      } while (false);
      return toolResult;
    },

    async get_corp_blueprints(toolUse, { characterId, req }) {
      let toolResult;
      do { // "break" leaves the tool with whatever result it has set
          // Corp hangar blueprints — requires a Director/CEO.
          // v1.23 — FIX: corp access follows the SELECTED view character (sidebar chip),
          // mirroring the Corp tab — NOT the primary chat character. The frontend sends
          // that character's token in X-Viewer-Token; it may be a Director ALT even when
          // the primary (chat) login is a non-Director. Resolve access against THAT
          // character + token (the token authorises ESI calls for its own characterId,
          // so both must come from the same character). Falls back to the chat token
          // when the header is absent (primary IS the director → unchanged behaviour).
          const authH = req.headers.authorization || '';
          const chatToken = authH.startsWith('Bearer ') ? authH.slice(7) : '';
          const viewerToken = String(req.headers['x-viewer-token'] || chatToken || '').trim();

          let viewerCharId = characterId; // chat (primary) character by default
          if (viewerToken && viewerToken !== chatToken) {
            try {
              const v = await security.extractCharacterFromToken(`Bearer ${viewerToken}`);
              viewerCharId = v.characterId;
            } catch (_) {
              viewerCharId = null; // bad/expired viewer token → deny below
            }
          }

          const access = (viewerToken && viewerCharId)
            ? await resolveViewerCorpAccess(viewerCharId, viewerToken)
            : { isDirector: false, corpId: null };
          if (!access.isDirector || !access.corpId) {
            toolResult = {
              error: 'not_director',
              message: "The selected character doesn't hold the Director (or CEO) role, so corp blueprints aren't accessible. Corp data is viewable when a Director is the selected character (the view chip in the sidebar) — switch to your Director character, or log that character in.",
            };
            break;
          }
          await ensureCorpDataFresh(access.corpId, viewerToken);
          const cbSearch = String(toolUse.input.search || '').replace(/[^a-zA-Z0-9 '\-]/g, '').trim();
          const cbType   = toolUse.input.type || 'all';
          const cbLimit  = Math.min(toolUse.input.limit || 50, 200);
          let cbWhere = `WHERE cb.corp_id = ? AND ${CORP_BP_USABLE_SQL}`;   // blueprints locked in Asset Safety can't be used
          const cbParams = [access.corpId];
          if (cbType === 'BPO') cbWhere += ' AND cb.runs = -1';
          else if (cbType === 'BPC') cbWhere += ' AND cb.runs >= 0';
          if (cbSearch) { cbWhere += " AND LOWER(COALESCE(i.name, '')) LIKE ?"; cbParams.push(`%${cbSearch.toLowerCase()}%`); }
          const cbRows = await dbAll(
            `SELECT COALESCE(i.name, 'Item #' || cb.type_id) AS name,
                    CASE WHEN cb.runs = -1 THEN 'BPO' ELSE 'BPC' END AS bp_type,
                    cb.material_efficiency AS me, cb.time_efficiency AS te, cb.runs,
                    b.product_id
             FROM corp_blueprints cb
             LEFT JOIN items i ON i.type_id = cb.type_id
             LEFT JOIN blueprints b ON b.blueprint_id = cb.type_id
             ${cbWhere} ORDER BY i.name ASC LIMIT ?`,
            [...cbParams, cbLimit]
          );
          const cbTotal = await dbGet(
            `SELECT COUNT(*) AS n FROM corp_blueprints cb LEFT JOIN items i ON i.type_id = cb.type_id ${cbWhere}`,
            cbParams
          );
          toolResult = {
            corp_name: access.corpName || `Corp ${access.corpId}`,
            total: cbTotal?.n ?? cbRows.length,
            showing: cbRows.length,
            blueprints: cbRows.map(r => ({ name: r.name, product_id: r.product_id ?? null, type: r.bp_type, me: r.me, te: r.te, runs: r.runs === -1 ? 'infinite' : r.runs })),
          };
          break;
      } while (false);
      return toolResult;
    },

    async analyze_blueprints(toolUse, { characterId, req, blueprints, assets, buildIds, AI_MINE_NOTE }) {
      const sortBy = toolUse.input.sortBy || 'profit';
      const wanted = Math.min(Number(toolUse.input.limit) || 20, 50);
      let toolResult;
      do { // "break" leaves the tool with whatever result it has set
          const analyzeRes = await selfFetch(`/api/analyze-blueprints`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ownedBlueprints: blueprints || [],  // Fixed: use blueprints from session cache
              assets: assets || [],
              sortBy,
              limit: 50,   // more than asked for: True Profit can change the order
              buildableOnly: toolUse.input.buildableOnly || false
            })
          });
          toolResult = await analyzeRes.json();
          if (!toolResult.results) break;
          const rows = [];
          for (const row of toolResult.results) rows.push(await withTrueProfit(row, { characterId, req, buildIds }));
          const ranked = { profit: 'profit', margin: 'profitMargin' }[sortBy];
          // Rows the panel can't price go last: a figure before fees must not outrank a True Profit.
          if (ranked) rows.sort((a, b) => !!b.net_figures - !!a.net_figures || b[ranked] - a[ranked]);
          toolResult = { ...toolResult, results: rows.slice(0, wanted), how_to_read: AI_MINE_NOTE };
          break;
      } while (false);
      return toolResult;
    },

    async diagnose_blueprints(toolUse, { characterId, req }) {
      let toolResult;
      do { // "break" leaves the tool with whatever result it has set
          try {
            const diagRes = await selfFetch(`/api/diagnose-t2/${characterId}`, {
              headers: { Authorization: req.headers.authorization || '' },
            });
            const diagData = await diagRes.json();
            toolResult = {
              summary: diagData.summary,
              total_blueprints: diagData.total,
              found_in_db: diagData.inDb?.length || 0,
              missing_from_db: diagData.notInDb?.length || 0,
              t2_found: diagData.t2InDb?.length || 0,
              t2_missing: diagData.t2NotInDb?.length || 0,
              missing_names: (diagData.notInDb || []).map(b => b.name),
              t2_missing_names: (diagData.t2NotInDb || []).map(b => b.name),
              note: diagData.t2NotInDb?.length > 0
                ? `${diagData.t2NotInDb.length} T2 blueprint(s) not in the SDE database — their chain data cannot be analysed until the database is updated.`
                : 'All T2 blueprints found in database.'
            };
          } catch (diagErr) {
            toolResult = { error: diagErr.message };
          }
          break;
      } while (false);
      return toolResult;
    },

    async get_t2_blueprints(toolUse, { blueprints }) {
      let toolResult;
      do { // "break" leaves the tool with whatever result it has set
          try {
            const t2Sort = toolUse.input.sort || 'name';
            const bpList = blueprints || [];

            // Single bulk query — items.meta_level=1 means T2
            const typeIds = bpList.map(b => b.type_id);
            let t2TypeIds = new Set();
            let nameMap   = {};

            let productIdMap = {}; // blueprint type_id → product type_id
            if (typeIds.length > 0) {
              const ph = typeIds.map(() => '?').join(',');
              const rows = await dbAll(`SELECT type_id, name, meta_level FROM items WHERE type_id IN (${ph})`, typeIds);
              rows.forEach(r => {
                nameMap[r.type_id] = r.name;
                if ((r.meta_level ?? 0) === 1) t2TypeIds.add(r.type_id);
              });
              const bpRows = await dbAll(`SELECT blueprint_id, product_id FROM blueprints WHERE blueprint_id IN (${ph})`, typeIds);
              bpRows.forEach(r => { productIdMap[r.blueprint_id] = r.product_id; });
            }

            let t2Blueprints = bpList
              .filter(bp => t2TypeIds.has(bp.type_id))
              .map(bp => ({ type_id: bp.type_id, product_id: productIdMap[bp.type_id] || null, name: nameMap[bp.type_id] || `Blueprint #${bp.type_id}`, quantity: bp.quantity, runs: bp.runs, me: bp.material_efficiency, te: bp.time_efficiency }));

            if (t2Sort === 'quantity') {
              t2Blueprints.sort((a, b) => b.quantity - a.quantity);
            } else {
              t2Blueprints.sort((a, b) => a.name.localeCompare(b.name));
            }

            toolResult = {
              total: t2Blueprints.length,
              total_blueprints: bpList.length,
              blueprints: t2Blueprints.map(bp => ({
                name: bp.name,
                type_id: bp.type_id,
                product_id: bp.product_id,
                owned: bp.runs === -1 ? 'BPO' : 'BPC',
                runs: bp.runs === -1 ? 'infinite' : bp.runs,
                me: bp.me,
                te: bp.te,
              })),
              summary: `Found ${t2Blueprints.length} T2 blueprints out of ${bpList.length} total`
            };
          } catch (t2Err) {
            toolResult = { error: t2Err.message, blueprints: [] };
          }
          break;
      } while (false);
      return toolResult;
    },

    async get_item_info(toolUse, { characterId }) {
      let toolResult;
      do { // "break" leaves the tool with whatever result it has set
          toolResult = await itemFacts(dbAll, toolUse.input, { characterId, getSession: getCharacterSession }).catch((err) => ({ error: `Item lookup failed: ${err.message}` }));
          break;
      } while (false);
      return toolResult;
    },
  };
};
