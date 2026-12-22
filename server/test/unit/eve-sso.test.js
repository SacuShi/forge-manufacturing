// Regression (Dec 2026): CCP's login service answers with an HTML page (HTTP 401/5xx) when it is down or rejects a
// request. res.json() on that threw "Unexpected token '<'" at players. readSsoReply turns it into a plain message.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { readSsoReply } = require('../../lib/eve-sso');

const reply = (status, body) => ({ status, text: async () => body });

describe('readSsoReply', () => {
  it('returns the JSON body of a normal reply, including CCP\'s JSON errors', async () => {
    expect(await readSsoReply(reply(200, '{"access_token":"abc"}'))).toEqual({ access_token: 'abc' });
    expect(await readSsoReply(reply(400, '{"error":"invalid_grant","error_description":"expired"}')))
      .toEqual({ error: 'invalid_grant', error_description: 'expired' });
  });

  it('turns an HTML error page into a message a player can act on', async () => {
    await expect(readSsoReply(reply(401, '<!DOCTYPE html><html></html>')))
      .rejects.toThrow("EVE's login service sent an unexpected reply (HTTP 401). Please try again in a minute.");
    await expect(readSsoReply(reply(502, '<html>Bad gateway</html>'))).rejects.toMatchObject({ ssoStatus: 502 });
  });
});
