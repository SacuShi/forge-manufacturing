'use strict';
// get_item_info: hard game data the AI advisor looks up instead of guessing — an item's volume (m³), whether a compressed
// form exists and how much more of it fits in the same space, and what reprocessing gives (with the volume of the output).
// Everything comes from the imported game data; a missing fact is reported as missing, never filled in.

const round = (n, dp = 2) => (Number.isFinite(n) ? Number(n.toFixed(dp)) : null);

const clampYield = (y) => {
  const n = Number(y);
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : 100;
};

const ITEM_COLS = 'type_id, name, packaged_volume, portion_size, reprocess_skill_id';

// ── Refining yield from the pilot's skills ─────────────────────────────────────────────────────────────────────
// Yield = (50 + rig) × (1 + security) × (1 + structure) × (1 + 0.03·Reprocessing) × (1 + 0.02·Reprocessing Efficiency)
//         × (1 + 0.02·the item's ore/ice processing skill) × (1 + implant).   (EVE University "Reprocessing"; the 0.03 / 0.02
// per-level steps, the 1 / 3 rig values, the 6% / 12% security and the 2% / 5.5% structure bonuses match the game data's
// dogma attributes 379, 378, lowSecModifier / nullSecModifier and strRefiningYieldBonus.) An NPC station replaces the first
// three terms with its own base (30-50%). The facility is not something FORGE knows, so it is a stated assumption.
const REPROCESSING = 3385, REPROCESSING_EFFICIENCY = 3389;
const REPROCESS_IMPLANTS = { 27175: 1, 27169: 2, 27174: 4 };            // Zainou 'Beancounter' Reprocessing RX-801 / 802 / 804 (percent)
const STRUCTURE_BONUS = { athanor: 0.02, tatara: 0.055, other_upwell: 0 };   // Raitaru, Astrahus etc. have none
const RIG_BASE = { none: 0, t1: 1, t2: 3 };
const SECURITY_BONUS = { high: 0, low: 0.06, null: 0.12 };                 // only counts when a reprocessing rig is fitted

function facilityBase(input) {
  const f = String(input.facility || 'npc_station');
  if (f in STRUCTURE_BONUS) {
    const rig = String(input.rig || 'none') in RIG_BASE ? String(input.rig || 'none') : 'none';
    const sec = rig === 'none' ? 0 : (SECURITY_BONUS[String(input.security || 'high')] ?? 0);
    const pct = (50 + RIG_BASE[rig]) * (1 + sec) * (1 + STRUCTURE_BONUS[f]);
    return { pct, label: `${f.replace('_', ' ')}, ${rig === 'none' ? 'no reprocessing rig' : `${rig.toUpperCase()} rig in ${input.security || 'high'}sec`}` };
  }
  const n = Number(input.npc_station_base_pct);
  const pct = Number.isFinite(n) && n >= 30 && n <= 50 ? n : 50;
  return { pct, label: `NPC station with a ${pct}% reprocessing plant` };
}

// pilot = { skills: [{ skill_id, active_skill_level }], implants: [type ids] } from the signed-in character, or undefined.
async function skillYield(dbAll, item, input, pilot) {
  if (!pilot || !Array.isArray(pilot.skills) || pilot.skills.length === 0) return null;
  if (!item.reprocess_skill_id) return null;                                  // not an ore/ice: the skill model above doesn't apply
  const lvl = (id) => Number(pilot.skills.find((s) => s.skill_id === id)?.active_skill_level) || 0;
  const [R, Re, Op] = [lvl(REPROCESSING), lvl(REPROCESSING_EFFICIENCY), lvl(item.reprocess_skill_id)];
  const implantPct = Math.max(0, ...(pilot.implants || []).map((id) => REPROCESS_IMPLANTS[id] || 0));
  const base = facilityBase(input);
  const pct = base.pct * (1 + 0.03 * R) * (1 + 0.02 * Re) * (1 + 0.02 * Op) * (1 + implantPct / 100);
  let opName = `skill #${item.reprocess_skill_id}`;
  try { opName = (await dbAll('SELECT name FROM items WHERE type_id = ?', [item.reprocess_skill_id]))[0]?.name || opName; } catch { /* keep the id */ }
  return {
    yield_pct: round(pct, 2),
    facility_assumed: base.label,
    facility_base_pct: round(base.pct, 2),
    skills_used: { Reprocessing: R, 'Reprocessing Efficiency': Re, [opName]: Op },
    implant_pct: implantPct,
  };
}

async function findItems(dbAll, { name, type_id }) {
  if (Number.isInteger(type_id)) return dbAll(`SELECT ${ITEM_COLS} FROM items WHERE type_id = ?`, [type_id]);
  const text = String(name || '').trim().replace(/[%_]/g, '');
  if (!text) return [];
  const exact = await dbAll(`SELECT ${ITEM_COLS} FROM items WHERE name = ? COLLATE NOCASE`, [text]);
  const like = await dbAll(
    `SELECT ${ITEM_COLS} FROM items WHERE name LIKE ? AND name <> ? COLLATE NOCASE ORDER BY length(name), name LIMIT 8`,
    [`%${text}%`, text],
  );
  return [...exact, ...like].slice(0, 8);
}

// Reprocessing outputs of one item: [{ material_id, quantity, name, m3 }]; [] when it has none or the data isn't loaded.
async function reprocessRows(dbAll, typeId) {
  try {
    return await dbAll(
      `SELECT r.material_id, r.quantity, i.name, i.packaged_volume AS m3
         FROM item_reprocess r LEFT JOIN items i ON i.type_id = r.material_id
        WHERE r.type_id = ? ORDER BY r.quantity * COALESCE(i.packaged_volume, 0) DESC`,
      [typeId],
    );
  } catch { return []; }
}

function reprocessFacts(item, rows, yieldPct) {
  const f = yieldPct / 100;
  const outputs = rows.map((r) => ({
    name: r.name,
    quantity: round(r.quantity * f),
    m3_each: r.m3 ?? null,
    m3_total: r.m3 == null ? null : round(r.quantity * f * r.m3),
  }));
  const known = outputs.every((o) => o.m3_total != null);
  const outM3 = known ? round(outputs.reduce((s, o) => s + o.m3_total, 0)) : null;
  if (outM3) for (const o of outputs) o.share_of_output_m3_pct = round((o.m3_total / outM3) * 100, 1);
  const inM3 = item.packaged_volume != null && item.portion_size ? round(item.packaged_volume * item.portion_size) : null;
  return {
    yield_pct: yieldPct,
    per_batch_of_units: item.portion_size ?? null,
    outputs: outputs.slice(0, 12),
    output_m3_per_batch: outM3,
    input_m3_per_batch: inM3,
    all_products_x_smaller: outM3 && inM3 ? round(inM3 / outM3) : null,
  };
}

// Do two items reprocess into the same outputs per batch? (a compressed ore/ice gives what the raw one does)
const sameOutputs = (a, b) => a.length > 0 && a.length === b.length
  && a.every((r) => b.some((s) => s.material_id === r.material_id && s.quantity === r.quantity));

async function compressedVariant(dbAll, item, rows) {
  if (/^compressed /i.test(item.name)) return null;
  const [c] = await dbAll(`SELECT ${ITEM_COLS} FROM items WHERE name = ? COLLATE NOCASE`, [`Compressed ${item.name}`]);
  if (!c) return null;
  const out = { name: c.name, m3_each: c.packaged_volume ?? null, reprocess_batch_units: c.portion_size ?? null };
  const cRows = await reprocessRows(dbAll, c.type_id);
  const rawM3 = item.packaged_volume * (item.portion_size || 1);
  const cM3 = c.packaged_volume * (c.portion_size || 1);
  if (sameOutputs(rows, cRows) && rawM3 > 0 && cM3 > 0) {
    out.same_reprocessing_output = true;
    out.hauls_x_more_per_m3 = round(rawM3 / cM3);
  }
  return out;
}

async function itemFacts(dbAll, input = {}, pilot) {
  const explicitYield = input.yield_pct != null;
  const found = await findItems(dbAll, input);
  if (found.length === 0) return { error: `FORGE's game data has no item matching "${input.name ?? input.type_id}". Say so; do not guess.` };

  const items = [];
  for (const item of found) {
    const rows = await reprocessRows(dbAll, item.type_id);
    const sy = explicitYield ? null : await skillYield(dbAll, item, input, pilot);
    const yieldPct = explicitYield ? clampYield(input.yield_pct) : (sy ? sy.yield_pct : 100);
    const out = {
      name: item.name,
      m3_each: item.packaged_volume ?? null,
      reprocess_batch_units: item.portion_size ?? null,
    };
    if (item.packaged_volume != null && item.portion_size) {
      const c = await compressedVariant(dbAll, item, rows);
      if (c) {
        out.compressed_form = c;
        if (c.hauls_x_more_per_m3) out.advice = `${item.name} can be compressed. Hauling ${c.name} instead moves about ${c.hauls_x_more_per_m3}x more in the same space.`;
      }
    }
    if (rows.length > 0 && item.packaged_volume != null) {
      out.reprocessing = reprocessFacts(item, rows, yieldPct);
      if (sy) out.reprocessing.yield_basis = { source: "the pilot's own trained skills and implants", ...sy };
      else if (explicitYield) out.reprocessing.yield_basis = { source: 'yield given by the pilot or caller' };
      else out.reprocessing.yield_basis = { source: 'game base outputs at 100%: ' + (pilot && !item.reprocess_skill_id ? 'the skill model only covers ore and ice, so this item is not adjusted for skills' : 'no pilot skills available') };
      const c = out.compressed_form;
      const cM3 = c && c.m3_each != null && c.reprocess_batch_units ? round(c.m3_each * c.reprocess_batch_units) : null;
      if (cM3 && out.reprocessing.output_m3_per_batch) {
        // Hauling EVERY product vs the compressed form, per batch. Above 1 = all the products together take less room. The products
        // are different goods with different prices and uses, so this is a space figure only, never a recommendation by itself.
        out.reprocessing.compressed_m3_per_batch = cM3;
        out.reprocessing.all_products_x_smaller_than_compressed = round(cM3 / out.reprocessing.output_m3_per_batch);
      }
    }
    items.push(out);
  }

  return {
    items,
    note: 'm3_each is the volume of ONE unit as hauled (packaged). reprocessing lists EACH product with its own m3 and share of the volume (they are different goods with different uses and prices; all_products_x_smaller_* assumes you haul all of them). '
      + 'Outputs are the game\'s base outputs scaled by yield_pct (default 100): '
      + 'for ore and ice with a signed-in pilot, yield_basis shows the yield computed from THEIR trained skills and implant; the facility (NPC station base, structure, rig, security) is not known to FORGE, so quote facility_assumed and offer the other cases '
      + '(call again with facility = npc_station | athanor | tatara | other_upwell, rig = none | t1 | t2, security = high | low | null, npc_station_base_pct 30-50, or yield_pct if they know their own). A field that is null or missing is data FORGE does not have: say so, never fill it from memory.',
  };
}

module.exports = { itemFacts };
