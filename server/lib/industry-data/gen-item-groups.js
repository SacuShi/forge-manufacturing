#!/usr/bin/env node
/**
 * Generates item-groups.json: every item group's name and its category, so the Assets search can match "ships", "rigs" etc.
 *
 *   node lib/industry-data/gen-item-groups.js <sde-dir>
 *
 * <sde-dir> is the extracted EVE Ref reference-data archive (groups.json, categories.json). Re-run after a CCP update
 * that adds item groups.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const SDE_DIR = process.argv[2];
if (!SDE_DIR) { console.error('usage: node gen-item-groups.js <sde-dir>'); process.exit(1); }
const read = (f) => JSON.parse(fs.readFileSync(path.join(SDE_DIR, f), 'utf8'));
const categories = read('categories.json');
const out = {};
for (const g of Object.values(read('groups.json'))) out[g.group_id] = [g.name.en, categories[g.category_id].name.en];
fs.writeFileSync(path.join(__dirname, 'item-groups.json'), JSON.stringify(out) + '\n');
