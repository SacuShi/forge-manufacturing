// server.js reads .env part-way down. Anything required before that line sees no keys, so nothing up there
// may pull in the token keys (a require above it once switched off Keepstar polling and remembered characters).
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const root = join(require.resolve('../../server.js'), '..');

describe('server.js start-up order', () => {
  it('does not read the encryption keys before .env is loaded', () => {
    const source = readFileSync(join(root, 'server.js'), 'utf8');
    const before = source.slice(0, source.indexOf("require('dotenv').config("));
    const early = [...before.matchAll(/require\('(\.\/[^']+)'\)/g)].map((m) => join(root, m[1]));
    const loaded = execFileSync(process.execPath, ['-e',
      `${JSON.stringify(early)}.forEach((p) => require(p));
       process.stdout.write(JSON.stringify(Object.keys(require.cache).some((k) => k.endsWith('token-crypto.js'))));
       process.exit(0);`], { cwd: root, encoding: 'utf8' });
    expect(early.length).toBeGreaterThan(0);
    expect(loaded.trim().endsWith('false')).toBe(true);
  });
});
