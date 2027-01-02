import { describe, it, expect } from 'vitest';
import { isTokenExpired } from '../jwt';

const token = (exp: number) => `x.${btoa(JSON.stringify({ exp }))}.y`;

describe('isTokenExpired', () => {
  it('reads the expiry the token itself carries, and never guesses', () => {
    expect(isTokenExpired(token(Date.now() / 1000 - 60))).toBe(true);
    expect(isTokenExpired(token(Date.now() / 1000 + 600))).toBe(false);
    expect(isTokenExpired('not a token')).toBe(false);
  });
});
