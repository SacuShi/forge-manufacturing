// The first run takes the history FORGE already holds, so the page does not start from nothing.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { initDatabase, dbRun } = require('../../lib/db.js');
const { initActivity, usageStats } = require('../../lib/activity.js');

describe('usage history', () => {
  it('is seeded once from dated records, counting each character once', async () => {
    await initDatabase(':memory:');
    await dbRun('CREATE TABLE ai_usage (character_id TEXT, created_at TEXT)');
    await dbRun('CREATE TABLE chat_history (character_id INTEGER, timestamp INTEGER)');
    await dbRun("INSERT INTO ai_usage VALUES ('5', datetime('now')), ('6', datetime('now', '-20 days'))");
    await dbRun('INSERT INTO chat_history VALUES (5, ?)', [Date.now()]);
    await initActivity();
    await initActivity();
    const s = await usageStats();
    expect([s.total, s.active1, s.active7, s.active30]).toEqual([2, 1, 1, 2]);
  });
});
