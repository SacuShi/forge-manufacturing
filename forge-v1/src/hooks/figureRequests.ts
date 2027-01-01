import { apiPost } from '../api/client';

// Shared by the chain and shopping-list hooks. Each call is a whole True Profit calculation against a rate limit the
// rest of the site shares, so identical requests in flight are sent once and only a passing failure is retried.

export const MAX_RETRIES = 4;
const inflight = new Map<string, Promise<unknown>>();

export function postShared<T>(path: string, body: unknown, token: string): Promise<T> {
  const key = `${path}|${token}|${JSON.stringify(body)}`;
  let request = inflight.get(key) as Promise<T> | undefined;
  if (!request) {
    request = apiPost<T>(path, body, token);
    inflight.set(key, request);
    const done = () => { inflight.delete(key); };
    request.then(done, done);
  }
  return request;
}

/** Prices still loading (503) or no connection. Anything else would fail the same way again. */
export const retryable = (e: unknown) => e instanceof TypeError || (e instanceof Error && e.message.startsWith('API 503'));
