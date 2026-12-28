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

// The refining yield is not computed here: it comes from lib/refining.js, which uses what the pilot saved under Setup → Refining
// (where they refine, rigs, which character refines) and that character's skills. With nothing saved there is no yield, and
// this says so; there is no default facility.
const { yieldFor } = require('./refining');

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

// Shown when the pilot's own yield is unknown: what a character with no refining skills gets at an NPC station.
const DEFAULT_YIELD_PCT = 50;

// pilot = { characterId, getSession, location?, assumeNpc?, implant? } for the signed-in character, or undefined (then there is no yield at all).
async function itemFacts(dbAll, input = {}, pilot) {
  const explicitYield = input.yield_pct != null;
  const found = await findItems(dbAll, input);
  if (found.length === 0) return { error: `FORGE's game data has no item matching "${input.name ?? input.type_id}". Say so; do not guess.` };

  const items = [];
  for (const item of found) {
    const rows = await reprocessRows(dbAll, item.type_id);
    const sy = explicitYield || !pilot ? null : await yieldFor(pilot.characterId, item, pilot.getSession, pilot.location || input.location, pilot.assumeNpc, pilot.implant);
    const known = explicitYield || (sy && sy.yield_pct != null);
    const yieldPct = explicitYield ? clampYield(input.yield_pct) : (known ? sy.yield_pct : DEFAULT_YIELD_PCT);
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
      if (explicitYield) out.reprocessing.yield_basis = { source: 'yield given by the pilot or caller' };
      else if (known) out.reprocessing.yield_basis = { source: "the pilot's saved refining location and the refiner character's skills", ...sy };
      else {
        // No yield is known: the quantities below are the 50% no-skills default, NOT what this pilot gets. Never quote them as theirs.
        out.reprocessing.yield_pct = null;
        out.reprocessing.quantities_are_at_default_50_percent = true;
        out.reprocessing.yield_basis = sy
          ? { source: 'unknown', needs: sy.needs, message: sy.message }
          : { source: 'unknown', needs: 'setup', message: 'No signed-in pilot, so no refining yield. Outputs are the 50% default for a character with no refining skills.' };
      }
      const c = out.compressed_form;
      const cM3 = c && c.m3_each != null && c.reprocess_batch_units ? round(c.m3_each * c.reprocess_batch_units) : null;
      if (cM3 && out.reprocessing.output_m3_per_batch) {
        // Hauling EVERY product vs the compressed form, per batch. Above 1 = all the products together take less room. The products
        // are different goods with different prices and uses, so this is a space figure only, never a recommendation by itself.
        out.reprocessing.compressed_m3_per_batch = cM3;
        out.reprocessing.all_products_x_smaller_than_compressed = round(cM3 / out.reprocessing.output_m3_per_batch);
      }
    }
    const uses = await dbAll(
      `SELECT ip.name AS product, b.product_quantity AS makes, bm.quantity AS needs
         FROM blueprint_materials bm
         JOIN blueprints b ON b.blueprint_id = bm.blueprint_id
         JOIN items ip ON ip.type_id = b.product_id
        WHERE bm.material_id = ?
        ORDER BY ip.name`, [item.type_id]).catch(() => []);
    if (uses.length) out.used_in = { total_blueprints: uses.length, shown: uses.slice(0, 40) };
    items.push(out);
  }

  return {
    items,
    note: 'm3_each is the volume of ONE unit as hauled (packaged). reprocessing lists EACH product with its own m3 and share of the volume (they are different goods with different uses and prices; all_products_x_smaller_* assumes you haul all of them). '
      + 'Outputs are the game\'s base outputs scaled by yield_pct. The yield comes from the pilot\'s SAVED refining location (Setup → Refining) and the refiner character\'s skills: yield_basis shows exactly what was used. '
      + 'If yield_basis.needs is set, there is NO yield: say what yield_basis.message says, quote no refined quantities as theirs, and send them to Setup → Refining. Use location = a saved location\'s name to compare another one, or yield_pct only if the pilot tells you their own. A field that is null or missing is data FORGE does not have: say so, never fill it from memory. '
      + 'used_in lists what is built from this item (base quantities per run, first 40 by name; total_blueprints is the full count).',
  };
}

module.exports = { itemFacts };
