'use strict';
// AI advisor tool: one lookup over the site data the other tools don't cover. Where a tab already works a figure out,
// this calls that tab's own route, so the advisor quotes what is on screen. Results are capped to keep them small.
const { getCached } = require('../cache');
const { HUB_CONFIG } = require('../hubs');
const { getCharacterSession } = require('../character-session');

const MAX_ROWS = 20;
const ESI = 'https://esi.evetech.net/latest';
const METALLURGY = 3409;
const ADVANCED_INDUSTRY = 3388;

const clean = (s) => String(s || '').replace(/[^a-zA-Z0-9 '\-]/g, '').trim().toLowerCase();
// One page of at most MAX_ROWS; total_rows and pages say what is left, so the whole list is reachable.
const capped = (rows, page) => {
  const pages = Math.max(1, Math.ceil(rows.length / MAX_ROWS));
  const at = Math.min(pages, Math.max(1, Math.floor(Number(page)) || 1));
  return { rows: rows.slice((at - 1) * MAX_ROWS, at * MAX_ROWS), total_rows: rows.length, ...(pages > 1 ? { page: at, pages } : {}) };
};

module.exports = (deps) => {
  const { dbAll, dbGet, esiFetch, selfFetch, keepstarAccess, KS_DENIED } = deps;

  async function namesOf(typeIds) {
    const ids = [...new Set(typeIds.filter(Boolean))];
    const map = new Map();
    for (let i = 0; i < ids.length; i += 900) {
      const part = ids.slice(i, i + 900);
      const rows = await dbAll(`SELECT type_id, name FROM items WHERE type_id IN (${part.map(() => '?').join(',')})`, part);
      for (const r of rows) map.set(r.type_id, r.name);
    }
    return map;
  }

  // One of this server's own routes, as the pilot. A refusal comes back as { error }.
  async function call(route, req, { body, token } = {}) {
    const headers = { Authorization: token ? `Bearer ${token}` : req.headers.authorization || '' };
    if (body) headers['Content-Type'] = 'application/json';
    const res = await selfFetch(route, { headers, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
    const data = await res.json().catch(() => ({}));
    return res.ok ? data : { error: data.error || `FORGE could not load this (${res.status})` };
  }

  async function hubFor(input, req) {
    const key = clean(input.hub) || 'jita';
    const id = key === 'c-j6mt' ? 'keepstar' : key;
    const hub = HUB_CONFIG[id];
    if (!hub) return { error: `Unknown hub: ${input.hub}` };
    if (id === 'keepstar' && await keepstarAccess(req) !== true) return { error: KS_DENIED };
    return { name: hub.name, regionId: hub.regionId };
  }

  async function locationName(id, req) {
    const route = id >= 1e12 ? `universe/structures/${id}` : id >= 60000000 && id < 70000000 ? `universe/stations/${id}`
      : id >= 30000000 && id < 34000000 ? `universe/systems/${id}` : null;
    if (route) {
      try {
        const res = await esiFetch(`${ESI}/${route}/`, { headers: { Authorization: req.headers.authorization || '' }, timeout: 5000 });
        if (res.ok) return (await res.json()).name;
      } catch { /* the id is shown instead */ }
    }
    return `location ${id} (name unavailable)`;
  }

  const sections = {
    async assets({ search, location, page }, { req, assets }) {
      const byItemId = new Map(assets.map((a) => [a.item_id, a]));
      const rootOf = (a) => {
        let at = a;
        for (let depth = 0; depth < 6 && byItemId.has(at.location_id); depth++) at = byItemId.get(at.location_id);
        return at.location_id;
      };
      const names = await namesOf(assets.map((a) => a.type_id));
      const want = clean(search);
      const stacks = new Map();
      for (const a of assets) {
        const name = names.get(a.type_id) || `Item #${a.type_id}`;
        if (want && !name.toLowerCase().includes(want)) continue;
        const where = rootOf(a);
        const key = `${a.type_id}:${where}`;
        const row = stacks.get(key) || { name, where, quantity: 0 };
        row.quantity += a.quantity || 0;
        stacks.set(key, row);
      }
      let rows = [...stacks.values()].sort((a, b) => b.quantity - a.quantity);
      const places = new Map();
      const resolve = async (list) => {
        const ids = [...new Set(list.map((r) => r.where))].filter((id) => !places.has(id));
        for (let i = 0; i < ids.length; i += 5) {
          await Promise.all(ids.slice(i, i + 5).map(async (id) => places.set(id, await locationName(id, req))));
        }
      };
      const at = String(location || '').trim().toLowerCase();
      if (at) {
        await resolve(rows);
        rows = rows.filter((r) => places.get(r.where).toLowerCase().includes(at));
      }
      const out = capped(rows, page);
      await resolve(out.rows);
      out.rows = out.rows.map((r) => ({ name: r.name, quantity: r.quantity, location: places.get(r.where) }));
      return out;
    },

    // Corp routes check the Director role themselves; the viewer token is the character selected in the sidebar.
    async corp_assets({ search, page }, { req }) {
      const offset = (Math.max(1, Math.floor(Number(page)) || 1) - 1) * MAX_ROWS;
      const data = await call(`/api/corp/assets?limit=${MAX_ROWS}&offset=${offset}&search=${encodeURIComponent(clean(search))}`, req,
        { token: req.headers['x-viewer-token'] });
      if (data.error) return data;
      return { rows: data.assets.map((a) => ({ name: a.name, quantity: a.total_quantity })), total_rows: data.meta.total };
    },

    async corp_jobs({ search, page }, { req }) {
      const data = await call('/api/corp/jobs', req, { token: req.headers['x-viewer-token'] });
      if (data.error) return data;
      const want = clean(search);
      return capped(data.jobs
        .filter((j) => !want || `${j.product_name} ${j.installer_name}`.toLowerCase().includes(want))
        .map((j) => ({ product: j.product_name, activity_id: j.activity_id, runs: j.runs, installer: j.installer_name, status: j.status, ends: j.end_date })), page);
    },

    async queue(input, { req, buildIds }) {
      const hub = await hubFor(input, req);
      if (hub.error) return hub;
      const data = await call('/api/queue-planner', req, { body: {
        regionId: hub.regionId, build_ids: buildIds, implants: req.body?.implants, decryptor_type: req.body?.decryptor_type,
      } });
      if (data.error) return data;
      return {
        hub: hub.name, horizon_hours: data.horizonHours, total_profit: data.summaryProfit, material_spend: data.totalMatSpend,
        message: data.message,
        jobs: data.recommendations.slice(0, MAX_ROWS).map((r) => ({ product: r.productName, runs: r.runs, profit: r.estimatedProfit, isk_per_hour: r.iskPerHour })),
        to_buy: (data.aggregateMaterials || []).filter((m) => m.shortageISK > 0).sort((a, b) => b.shortageISK - a.shortageISK)
          .slice(0, MAX_ROWS).map((m) => ({ name: m.name, short: m.shortage, isk: m.shortageISK })),
      };
    },

    async research(input, { characterId, req, blueprints }) {
      const hub = await hubFor(input, req);
      if (hub.error) return hub;
      const { skillMap } = getCharacterSession(characterId);
      const data = await call('/api/me-research-roi', req, { body: {
        blueprints, regionId: hub.regionId, metallurgy: skillMap[METALLURGY] || 0, advancedIndustry: skillMap[ADVANCED_INDUSTRY] || 0,
      } });
      if (data.error) return data;
      const want = clean(input.search);
      return { hub: hub.name, ...capped(data.items
        .filter((i) => !want || i.productName.toLowerCase().includes(want))
        .map((i) => ({ product: i.productName, me: i.currentME, target_me: i.targetME, saving_per_run: Math.round(i.savingPerRun),
                       research_hours: i.researchTimeSec == null ? null : Math.round(i.researchTimeSec / 360) / 10 })), input.page) };
    },

    async appraise(input, { req }) {
      const hub = await hubFor(input, req);
      if (hub.error) return hub;
      const items = (Array.isArray(input.items) ? input.items : []).map((i) => ({ name: String(i.name || ''), qty: i.qty }));
      if (!items.length) return { error: 'List the items to appraise as items: [{ name, qty }].' };
      const data = await call('/api/appraise', req, { body: { items, regionId: hub.regionId } });
      if (data.error) return data;
      return { hub: data.hubName, total_sell: data.totalSell, total_buy: data.totalBuy,
               rows: data.items.map((i) => ({ name: i.name, qty: i.qty, sell: i.sell, buy: i.buy })) };
    },

    async setup(_input, { req }) {
      const industry = await call('/api/industry-settings', req);
      if (industry.error) return industry;
      const refining = await call('/api/refining-setup', req);
      // Only what is set: empty, zero and id-only fields would cost tokens and say nothing.
      const set = Object.fromEntries(Object.entries(industry).filter(([k, v]) =>
        v !== null && v !== 0 && v !== '' && v !== '[]' && !/character_id|_at$|_region_id|_type_id|_char_id/.test(k)));
      const rigNames = async (json) => {
        let ids = [];
        try { ids = JSON.parse(json || '[]'); } catch { /* none */ }
        const names = await namesOf(ids);
        return ids.map((id) => names.get(id) || `Item #${id}`);
      };
      for (const k of ['rig_ids', 'invention_rig_ids', 'reaction_rig_ids']) if (set[k]) set[k] = await rigNames(set[k]);
      for (const [label, id] of [['structure', industry.structure_type_id], ['reaction_structure', industry.reaction_structure_type_id]]) {
        if (id) set[label] = (await namesOf([id])).get(id) || `Item #${id}`;
      }
      return { industry: set, refining_locations: refining.error ? refining : refining.facilities };
    },

    async pi_plans(_input, { req }) {
      const data = await call('/api/pi-planner/saved', req);
      if (data.error) return data;
      return { saved_plans: data.plans.map((p) => ({ slot: p.slot, region_id: p.regionId, mode: p.mode, colony_slots: p.colonySlots, targets: p.targets.map((t) => t.name) })) };
    },

    async pi_planner({ search, region }, { req }) {
      const where = await dbGet('SELECT region_id, name FROM sde_regions WHERE LOWER(name) = ?', [clean(region)]);
      const target = await dbGet('SELECT type_id, name FROM items WHERE pi_tier > 0 AND LOWER(name) = ?', [clean(search)]);
      if (!where || !target) return { error: 'Needs region (exact region name) and search (exact PI product name).' };
      const data = await call('/api/pi-planner/plan', req, { body: { regionId: where.region_id, targetTypeIds: [target.type_id] } });
      if (data.error) return data;
      const best = data.candidates[0];
      return { region: where.name, target: target.name, note: data.note, reason: data.reason, ...(best ? {
        systems: best.systems.map((s) => s.name),
        planets: best.planets.slice(0, MAX_ROWS).map((p) => ({ planet: `${p.planetTypeName} ${p.planetIndex}`, does: p.assignment.kind,
          makes: p.assignment.extractName || p.assignment.p2?.name || p.assignment.products?.map((x) => x.name).join(', ') })),
      } : {}) };
    },
  };

  return {
    async lookup_my_data(toolUse, context) {
      const section = String(toolUse.input.section || '');
      if (!Object.hasOwn(sections, section)) return { error: `Unknown section: ${section}` };
      // Sections that read the session fall back to it when a call does not carry the lists.
      const session = getCached(`session:${context.characterId}`) || {};
      return sections[section](toolUse.input, {
        ...context, assets: context.assets || session.assets || [], blueprints: context.blueprints || session.blueprints || [],
      });
    },
  };
};
