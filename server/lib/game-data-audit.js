'use strict';
// Compares what FORGE's database holds with the current game data (the same files sde-import.js reads) and reports
// what differs. Pure: it takes rows and parsed JSON and returns a report; sde-import.js --audit supplies both and prints it.

const SAME = 1e-6;
const nameOf = (t) => (typeof t?.name === 'string' ? t.name : t?.name?.en ?? null);
const wantVolume = (t) => t.packaged_volume ?? t.volume ?? null;
const firstProduct = (act) => Object.values(act?.products || {})[0];
const matMap = (act) => new Map(Object.values(act?.materials || {}).map((m) => [Number(m.type_id), m.quantity]));

function auditGameData({ items, blueprints, bpMaterials, reprocess }, typesData, bpData) {
  const used = new Set([...blueprints.map((b) => b.product_id), ...bpMaterials.map((m) => m.material_id)]);

  const volumes = [], names = [];
  let itemsChecked = 0;
  for (const it of items) {
    const t = typesData[it.type_id];
    if (!t) continue;
    itemsChecked++;
    const want = wantVolume(t);
    const have = it.packaged_volume;
    if (want != null && (have == null || Math.abs(have - want) > SAME)) volumes.push({ type_id: it.type_id, name: it.name, have, want, used: used.has(it.type_id) });
    const wantName = nameOf(t);
    if (wantName && it.name && wantName !== it.name) names.push({ type_id: it.type_id, have: it.name, want: wantName });
  }

  const matsByBp = new Map();
  for (const m of bpMaterials) {
    if (!matsByBp.has(m.blueprint_id)) matsByBp.set(m.blueprint_id, new Map());
    matsByBp.get(m.blueprint_id).set(m.material_id, m.quantity);
  }
  const recipes = [], notInGame = [];
  const inDb = new Set();
  for (const b of blueprints) {
    inDb.add(b.blueprint_id);
    const kind = b.activity_id === 9 ? 'reaction' : 'manufacturing';
    const act = bpData[b.blueprint_id]?.activities?.[kind];
    const p = firstProduct(act);
    if (!act || !p) { notInGame.push(b.blueprint_id); continue; }
    const diffs = [];
    if (p.type_id !== b.product_id) diffs.push(`makes ${b.product_id}, game says ${p.type_id}`);
    if ((p.quantity || 1) !== (b.product_quantity ?? 1)) diffs.push(`quantity ${b.product_quantity} → ${p.quantity || 1}`);
    const wantTime = act.time || (kind === 'reaction' ? 3600 : 0);
    if (wantTime !== b.build_time) diffs.push(`build time ${b.build_time}s → ${wantTime}s`);
    const have = matsByBp.get(b.blueprint_id) || new Map(), want = matMap(act);
    for (const [id, q] of want) {
      if (!have.has(id)) diffs.push(`missing material ${id} ×${q}`);
      else if (have.get(id) !== q) diffs.push(`material ${id}: ${have.get(id)} → ${q}`);
    }
    for (const id of have.keys()) if (!want.has(id)) diffs.push(`material ${id} no longer used`);
    if (diffs.length) recipes.push({ blueprint_id: b.blueprint_id, product_id: b.product_id, diffs });
  }
  const missingBlueprints = Object.entries(bpData)
    .filter(([id, bp]) => {
      const act = bp.activities?.manufacturing || bp.activities?.reaction;
      // The import skips a manufacturing blueprint that lists no materials (nothing to cost), so it isn't "missing".
      const costable = bp.activities?.reaction || Object.keys(act?.materials || {}).length > 0;
      return !inDb.has(Number(id)) && act && firstProduct(act) && costable;
    }).length;

  const reproHave = new Map();
  for (const r of reprocess) {
    if (!reproHave.has(r.type_id)) reproHave.set(r.type_id, new Map());
    reproHave.get(r.type_id).set(r.material_id, r.quantity);
  }
  const reprocessing = [];
  let reprocessChecked = 0;
  for (const [id, t] of Object.entries(typesData)) {
    const want = Object.values(t.type_materials || {});
    if (want.length === 0) continue;
    reprocessChecked++;
    const have = reproHave.get(Number(id));
    const same = have && have.size === want.length && want.every((m) => have.get(Number(m.material_type_id)) === m.quantity);
    if (!same) reprocessing.push({ type_id: Number(id), name: nameOf(t) });
  }

  return { itemsChecked, volumes, names, recipes, notInGame, missingBlueprints, blueprintsChecked: blueprints.length, reprocessChecked, reprocessing };
}

// Plain-text summary for the console: counts first, then a few examples of each kind.
function formatAudit(r, examples = 15) {
  const usedVol = r.volumes.filter((v) => v.used);
  const lines = [
    `Items checked: ${r.itemsChecked}.  Volume differs: ${r.volumes.length} (${usedVol.length} used in recipes).  Name differs: ${r.names.length}.`,
    `Blueprints checked: ${r.blueprintsChecked}.  Recipe differs: ${r.recipes.length}.  Not in the game data any more: ${r.notInGame.length}.  In the game data but missing here: ${r.missingBlueprints}.`,
    `Reprocessing: ${r.reprocessChecked} items in the game data; ${r.reprocessing.length} missing or different here.`,
  ];
  const show = (title, list, fmt) => { if (list.length) { lines.push('', `${title} (first ${Math.min(examples, list.length)} of ${list.length}):`, ...list.slice(0, examples).map(fmt)); } };
  show('Volumes used in recipes', usedVol, (v) => `  ${v.name} (${v.type_id}): FORGE ${v.have ?? 'none'} m³, game ${v.want} m³`);
  show('Recipes', r.recipes, (x) => `  blueprint ${x.blueprint_id} (makes ${x.product_id}): ${x.diffs.slice(0, 4).join('; ')}`);
  show('Names', r.names, (n) => `  ${n.type_id}: "${n.have}" → "${n.want}"`);
  lines.push('', r.volumes.length + r.recipes.length + r.reprocessing.length + r.missingBlueprints === 0
    ? 'Everything audited matches the game data.'
    : 'Differences found. Volumes and reprocessing are fixed by re-running the import; recipes are only added, never updated, by the current import.');
  return lines.join('\n');
}

module.exports = { auditGameData, formatAudit };
