/** The router decodes addresses, so `/%68/token` is the same page as `/h/token`. */
function decode(pathname: string): string {
  try {
    return decodeURI(pathname);
  } catch {
    return pathname;
  }
}

/** Adds the headers that protect secret links and the pages behind them. */
export function protectAnswer(headers: Headers, pathname: string): void {
  if (/^\/[ehr](?:\/|$)/.test(decode(pathname))) {
    // Never contains the path. With `no-referrer`, browsers would send forms with `Origin: null`,
    // and the server rejects those.
    headers.set('referrer-policy', 'origin');
    headers.set('cache-control', 'no-store');
    headers.set('x-robots-tag', 'noindex');
  }
  // SvelteKit adds the policy of `vite.config.ts` to all pages except its last resort for errors.
  if (
    headers.get('content-type')?.startsWith('text/html') &&
    !headers.has('content-security-policy')
  ) {
    headers.set('content-security-policy', "default-src 'none'; frame-ancestors 'none'");
  }
}
