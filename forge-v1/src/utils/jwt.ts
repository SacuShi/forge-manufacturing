/**
 * Decode a JWT payload without verifying the signature (verification happens server-side).
 * Uses TextDecoder so non-ASCII character names (accents etc.) are handled correctly;
 * atob() alone produces Latin-1 corruption for multi-byte UTF-8 sequences.
 */
export function decodeJwtPayload(token: string): Record<string, unknown> {
  const part   = token.split('.')[1] ?? '';
  const padded = part.replace(/-/g, '+').replace(/_/g, '/');
  const pad    = '=='.slice(0, (4 - (padded.length % 4)) % 4);
  const bytes  = Uint8Array.from(atob(padded + pad), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
}

/** True only when the token itself says it has run out; anything unreadable is left for the server to judge. */
export function isTokenExpired(token: string): boolean {
  try {
    const { exp } = decodeJwtPayload(token);
    return typeof exp === 'number' && exp * 1000 <= Date.now();
  } catch {
    return false;
  }
}
