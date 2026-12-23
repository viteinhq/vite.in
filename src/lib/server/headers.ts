import { subscribe } from 'node:diagnostics_channel';
import type { IncomingMessage, ServerResponse } from 'node:http';

/** True for the addresses that never lead near a secret link: start page, health check and files. */
export function isPublicAddress(address: string | undefined): boolean {
  if (!address?.startsWith('/')) return false;
  // The same steps as in the Node adapter, so that `/_app/../h/token` is not a file of the app.
  const full = `http://localhost${address}`;
  const pathname = URL.canParse(full) ? new URL(full).pathname : undefined;
  return pathname === '/' || pathname === '/healthz' || !!pathname?.startsWith('/_app/');
}

/**
 * Adds the headers that protect secret links to every other answer of this process. SvelteKit
 * gives some answers without calling `handle`, such as redirects for a slash at the end.
 */
export function protectAnswers(): void {
  subscribe('http.server.request.start', (message) => {
    const { request, response } = message as { request: IncomingMessage; response: ServerResponse };
    if (isPublicAddress(request.url)) return;
    // Never contains the path. With `no-referrer`, browsers would send forms with `Origin: null`,
    // and the server rejects those.
    response.setHeader('referrer-policy', 'origin');
    // SvelteKit may replace this, but only by a value that also contains `no-store`.
    response.setHeader('cache-control', 'no-store');
    response.setHeader('x-robots-tag', 'noindex');
  });
}

/** SvelteKit adds the policy of `vite.config.ts` to all pages except its last resort for errors. */
export function addMissingPolicy(headers: Headers): void {
  if (
    headers.get('content-type')?.startsWith('text/html') &&
    !headers.has('content-security-policy')
  ) {
    headers.set('content-security-policy', "default-src 'none'; frame-ancestors 'none'");
  }
}
