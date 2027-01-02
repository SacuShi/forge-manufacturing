'use strict';
// AI advisor tool dispatch: executes one tool call from the model and returns a plain result object.
// Extracted from server.js; everything it needs from the server is injected so it stays testable.
const { HUB_CONFIG } = require('./hubs');
const MINE = require('./ai-my-blueprints');

function createAiTools({ CORP_BP_USABLE_SQL, PORT, REGIONS, VALID_REGIONS, dbAll, dbGet, ensureCorpDataFresh, esiFetch, fetch, getItemPricesAllRegions, hubBooks, ensureHubPollerRunning, resolveViewerCorpAccess, security, yourFactors, panelFigures }) {
  // Tells the advisor how to read price_source on precomputed rows (a Jita price is not a hub price).
  const AI_PRICE_SOURCE_NOTE = "price_source 'jita_fallback' means nobody lists this item at the hub, so sell_price is Jita's current price  "
    + "the hub itself has no market for it. Say so when recommending it.";
  // How to read the figures: the pilot's blueprints, and the components they chose to build (ticked in their browser).
  const mineNote = (buildIds) => " Rows with your_blueprint use the pilot's own blueprint ME/TE; rows without it assume ME 0."
    + " Rows with net_figures are the item panel's own: one run after materials, job fees, broker fee, sales tax, invention and freight."
    + " Profit on other rows is before job fees, sales fees and invention. "
    + (buildIds.length > 0
      ? "Rows with your_build_choices count the components the pilot chose to build themselves (named there: their materials, job fees "
        + "and build time, with ISK/hr over the whole chain); every other component is BOUGHT at market. Ticks only apply where the pilot holds that component's blueprint."
      : "The pilot has chosen to build no components, so every component is BOUGHT at market.");

  // The pilot's material and time factors for one product; ME/TE alone if the full calculation can't run.
  async function factorsFor(characterId, productId, mine, regionId, buildIds = []) {
    const full = await yourFactors?.(characterId, { productId, ...mine, regionId, buildIds }).catch(() => null);
    return full || MINE.plainFactors(mine);
  }

  // The item panel's own figures for one run (fees, tax, freight, invention, implants), so the advisor quotes what is
  // on screen. Null when the panel can't price it.
  const netFor = (characterId, productId, mine, regionId, buildIds, choices) =>
    panelFigures?.(characterId, { ...choices, product_id: productId, me: mine?.me ?? 0, te: mine?.te ?? 0,
                                  runs: 1, regionId, build_ids: buildIds }).catch(() => null);

  // Pre-computed rows with the pilot's figures where they own the blueprint or their build choices change the row, re-ranked.
  async function withMine(rows, { characterId, owned, regionId, sortCol, buildIds = [], choices = {} }) {
    const out = [];
    for (const row of rows) {
      const mine = owned.get(row.product_id);
      const net = await netFor(characterId, row.product_id, mine, regionId, buildIds, choices);
      if (net) {
        out.push({ ...row, profit: net.profit, profit_margin: parseFloat(net.margin.toFixed(1)), isk_per_hour: net.isk_per_hour,
                   material_cost: net.material_cost, net_figures: true, ...(mine ? { your_blueprint: mine } : {}) });
        continue;
      }
      if (!mine && buildIds.length === 0) { out.push(row); continue; }
      const f = await factorsFor(characterId, row.product_id, mine || { me: 0, te: 0 }, regionId, buildIds);
      if (!mine && !f.built?.length) { out.push(row); continue; }   // no blueprint and no built component in this recipe: the list's own figure
      const r = MINE.applyToRow(row, mine, f);
      if (f.built?.length) r.your_build_choices = await MINE.builtNames(f.built, dbAll);
      out.push(r);
    }
    return out.sort((a, b) => (b[sortCol] ?? -Infinity) - (a[sortCol] ?? -Infinity));
  }

  // This server's own routes, marked as internal so they skip the shared rate limit.
  const selfFetch = (route, opts = {}) =>
    fetch(`http://localhost:${PORT}${route}`, { ...opts, headers: { ...opts.headers, ...security.internalHeaders } });

  const KS_REGION = HUB_CONFIG.keepstar.regionId;
  const KS_DENIED = 'C-J6MT data is only available to pilots confirmed to have docking access.';
  // Same rule as the app. true / false, or null when the check itself failed.
  async function keepstarAccess(req) {
    try {
      const dock = await selfFetch(`/api/can-dock-keepstar`, { headers: { Authorization: req.headers.authorization } });
      return dock.ok ? (await dock.json()).canDock !== false : null;
    } catch { return null; }
  }
  // Drops Keepstar rows unless access is confirmed; only checks when there are any.
  async function visibleRows(rows, key, req) {
    if (!rows.some((r) => Number(r[key]) === KS_REGION) || await keepstarAccess(req) === true) return rows;
    return rows.filter((r) => Number(r[key]) !== KS_REGION);
  }

  const deps = {
    CORP_BP_USABLE_SQL, PORT, REGIONS, VALID_REGIONS, dbAll, dbGet, ensureCorpDataFresh, esiFetch, fetch, getItemPricesAllRegions, hubBooks, ensureHubPollerRunning, resolveViewerCorpAccess, security, yourFactors, AI_PRICE_SOURCE_NOTE, factorsFor, netFor, withMine, selfFetch, KS_REGION, KS_DENIED, keepstarAccess, visibleRows,
  };
  // own properties only: the tool name comes from the model
  const handlers = Object.assign(Object.create(null), require('./ai-tools/pilot')(deps), require('./ai-tools/blueprint')(deps), require('./ai-tools/market')(deps), require('./ai-tools/lookup')(deps));

  async function executeAiTool(toolUse, { characterId, req, jobs, blueprints, assets, buildIds = [] }) {
    let toolResult;
    const AI_MINE_NOTE = mineNote(buildIds);

    try {
      const handler = handlers[toolUse.name];
      toolResult = handler
        ? await handler(toolUse, { characterId, req, jobs, blueprints, assets, buildIds, AI_MINE_NOTE })
        : { error: `Unknown tool: ${toolUse.name}` };
    } catch (err) {
      toolResult = { error: err.message };
    }
    return toolResult;
  }

  return { executeAiTool };
}

module.exports = { createAiTools };
