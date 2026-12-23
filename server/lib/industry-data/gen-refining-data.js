#!/usr/bin/env node
/**
 * Generates refining.json: the structures, rigs, skills and implants that decide a pilot's refining yield.
 *
 *   node lib/industry-data/gen-refining-data.js <sde-dir>
 *
 * <sde-dir> is the extracted EVE Ref reference-data archive (types.json, groups.json). Rig coverage (asteroid / ice / moon
 * ore) comes from the rig's own game effects via ESI's public dogma endpoints, so nothing is hand-typed. Re-run after a
 * CCP refining change.
 *
 * Yield = (50 + rig) × (1 + security) × (1 + structure) × (1 + 0.03·Reprocessing) × (1 + 0.02·Reprocessing Efficiency)
 *         × (1 + 0.02·ore/ice skill) × (1 + implant)        (lib/refining.js)
 */
'use strict';
const fs = require('fs');
const path = require('path');

const SDE_DIR = process.argv[2];
if (!SDE_DIR) { console.error('usage: node gen-refining-data.js <sde-dir>'); process.exit(1); }
const OUT = process.env.GEN_OUT || __dirname;
const types = JSON.parse(fs.readFileSync(path.join(SDE_DIR, 'types.json'), 'utf8'));
const nm = (t) => t?.name?.en || t?.name || '';
const attr = (t, id) => { const a = t?.dogma_attributes?.[id]; return a && typeof a === 'object' ? a.value : a; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function esi(p) {
  const r = await fetch(`https://esi.evetech.net/latest${p}?datasource=tranquility`, { headers: { 'User-Agent': 'FORGE-refining-data-gen' } });
  if (!r.ok) throw new Error(`ESI ${p} -> ${r.status}`);
  await sleep(60);
  return r.json();
}

// Attribute ids (names checked against dogma_attributes.json): 717 refiningYieldMultiplier, 2722 strRefiningYieldBonus,
// 2355/2356/2357 hi/low/null sec modifier, 1547 rigSize, 379 refiningYieldMutator (skills and implants), 790 reprocessingSkillType.
const A = { YIELD_MULT: 717, STR_BONUS: 2722, SEC_HI: 2355, SEC_LOW: 2356, SEC_NULL: 2357, RIG_SIZE: 1547, IMPLANT_PCT: 379 };
const SIZE = { 2: 'M', 3: 'L', 4: 'XL' };
const EFFECT_CLASS = { structureRigAsteroidOreYield: 'asteroid', structureRigIceYield: 'ice', structureRigMoonOreYield: 'moon' };

(async () => {
  const byName = (n) => Object.values(types).find((t) => nm(t) === n);

  // Structures that can run a reprocessing service. Only Athanor and Tatara carry their own yield bonus.
  const structures = {};
  for (const n of ['Raitaru', 'Azbel', 'Sotiyo', 'Astrahus', 'Fortizar', 'Keepstar', 'Athanor', 'Tatara']) {
    const t = byName(n);
    if (!t) throw new Error(`structure ${n} not found`);
    structures[t.type_id] = { name: n, size: SIZE[attr(t, A.RIG_SIZE)], bonusPct: attr(t, A.STR_BONUS) || 0 };
  }
  const service = byName('Standup Reprocessing Facility I');
  const servicePct = Math.round(attr(service, A.YIELD_MULT) * 100);

  // Rigs: one per Structure Resource Rig group; its effects say which ore classes it improves.
  const groupClasses = {};
  const rigs = {};
  for (const t of Object.values(types)) {
    const n = nm(t);
    if (!/^Standup (M|L|XL)-Set .*(Ore Grading Processor|Ice Grading Processor|Reprocessing Monitor) (I|II)$/.test(n)) continue;
    if (!groupClasses[t.group_id]) {
      const live = await esi(`/universe/types/${t.type_id}`);
      const classes = [];
      for (const e of live.dogma_effects || []) { const c = EFFECT_CLASS[(await esi(`/dogma/effects/${e.effect_id}`)).name]; if (c) classes.push(c); }
      if (classes.length === 0) throw new Error(`rig ${n} has no refining-yield effect`);
      groupClasses[t.group_id] = classes.sort();
    }
    rigs[t.type_id] = {
      name: n, size: SIZE[attr(t, A.RIG_SIZE)], group: t.group_id, classes: groupClasses[t.group_id],
      rigPct: Math.round(attr(t, A.YIELD_MULT) * 100 - servicePct),          // 51% -> +1 (T1), 53% -> +3 (T2)
      sec: { hi: attr(t, A.SEC_HI), low: attr(t, A.SEC_LOW), null: attr(t, A.SEC_NULL) },
    };
  }

  // The ore / ice processing skill each refinable item uses is stored per item by sde-import.js (attribute 790). Which
  // rig class a skill belongs to follows from its name; skills for ore types the rigs' effects don't name are left out.
  const skillClass = {};
  const skillIds = new Set();
  for (const t of Object.values(types)) { const s = attr(t, 790); if (s) skillIds.add(s); }
  for (const id of skillIds) {
    const n = nm(types[id]);
    if (/^Ice Processing$/.test(n)) skillClass[id] = 'ice';
    else if (/Moon Ore Processing$/.test(n)) skillClass[id] = 'moon';
    else if (/^(Simple|Coherent|Variegated|Complex) Ore Processing$|^Mercoxit Ore Processing$|^Veldspar Processing$/.test(n)) skillClass[id] = 'asteroid';
  }

  const implants = {};
  for (const t of Object.values(types)) if (/^Zainou 'Beancounter' Reprocessing RX-80\d$/.test(nm(t))) implants[t.type_id] = attr(t, A.IMPLANT_PCT);

  const out = { servicePct, structures, rigs, skills: { reprocessing: 3385, efficiency: 3389, classOf: skillClass }, implants };
  fs.writeFileSync(path.join(OUT, 'refining.json'), JSON.stringify(out, null, 2) + '\n');
  console.log(`refining.json: ${Object.keys(structures).length} structures, ${Object.keys(rigs).length} rigs, ${Object.keys(skillClass).length} classed skills, ${Object.keys(implants).length} implants`);
})().catch((e) => { console.error(e); process.exit(1); });
