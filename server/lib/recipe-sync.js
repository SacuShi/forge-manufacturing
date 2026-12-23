'use strict';
// Recipe import step shared by the manufacturing and reaction imports in sde-import.js (kept here so it can be tested).

// One recipe, kept in step with the game data: added if new, otherwise corrected when the game changed it (product, quantity,
// build time, or any material). Returns 'added' | 'updated' | 'same'. Call inside a transaction.
async function syncRecipe({ dbRun, dbAll, dbGet }, bpId, activityId, product, buildTime, materials) {
  const qty = product.quantity || 1;
  const wanted = new Map();
  for (const m of materials) if (!wanted.has(m.type_id)) wanted.set(m.type_id, m.quantity);

  const cur = await dbGet('SELECT product_id, product_quantity, build_time, activity_id FROM blueprints WHERE blueprint_id = ?', [bpId]);
  let status = 'added';
  if (!cur) {
    await dbRun(
      'INSERT INTO blueprints (blueprint_id, product_id, product_quantity, build_time, activity_id) VALUES (?, ?, ?, ?, ?)',
      [bpId, product.type_id, qty, buildTime, activityId]
    );
  } else {
    const have = new Map((await dbAll('SELECT material_id, quantity FROM blueprint_materials WHERE blueprint_id = ?', [bpId])).map((r) => [r.material_id, r.quantity]));
    const same = cur.product_id === product.type_id && cur.product_quantity === qty && cur.build_time === buildTime
      && cur.activity_id === activityId && have.size === wanted.size && [...wanted].every(([id, q]) => have.get(id) === q);
    if (same) return 'same';
    status = 'updated';
    await dbRun(
      'UPDATE blueprints SET product_id = ?, product_quantity = ?, build_time = ?, activity_id = ? WHERE blueprint_id = ?',
      [product.type_id, qty, buildTime, activityId, bpId]
    );
    await dbRun('DELETE FROM blueprint_materials WHERE blueprint_id = ?', [bpId]);
  }
  for (const [id, q] of wanted) {
    await dbRun('INSERT INTO blueprint_materials (blueprint_id, material_id, quantity) VALUES (?, ?, ?)', [bpId, id, q]);
  }
  return status;
}

module.exports = { syncRecipe };
