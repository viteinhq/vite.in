import { isDatabaseReachable } from '#lib/server/db/client.ts';
import type { RequestHandler } from './$types';

/** For monitoring. The answer is public, so it never says what is wrong. */
export const GET: RequestHandler = async () => {
  const reachable = await isDatabaseReachable();
  return new Response(reachable ? 'ok' : 'unavailable', {
    status: reachable ? 200 : 503,
    headers: { 'cache-control': 'no-store', 'content-type': 'text/plain' }
  });
};
