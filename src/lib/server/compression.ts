import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

// Only for pages without a secret that lasts, see B42 in docs/sicherheit/bedrohungsmodell.md.

const compress = promisify(gzip);

/** Reads the header of a browser. Without it, or when another form is preferred, false. */
export function acceptsGzip(header: string | null): boolean {
  const weights = new Map<string, number>();
  for (const part of (header ?? '').toLowerCase().split(',')) {
    const [name = '', ...parameters] = part.split(';').map((text) => text.trim());
    const weight = parameters.find((text) => text.startsWith('q='))?.slice(2) ?? '1';
    // Something that is no number counts as a refusal.
    weights.set(name, Number(weight) || 0);
  }
  const accepted = weights.get('gzip') ?? weights.get('x-gzip') ?? weights.get('*') ?? 0;
  return accepted > 0 && accepted >= (weights.get('identity') ?? 0);
}

/**
 * Compresses a page if the browser accepts it. Works outside of the main thread, so other requests
 * do not wait. A proxy leaves the result as it is, because the header names its form.
 */
export async function compressPage(page: Response, accepted: string | null): Promise<Response> {
  if (!page.headers.get('content-type')?.startsWith('text/html')) return page;
  // Also when nothing is compressed, because another browser gets something else.
  page.headers.append('vary', 'Accept-Encoding');
  if (page.status !== 200 || page.headers.has('content-encoding') || !acceptsGzip(accepted)) {
    return page;
  }
  const bytes = await compress(await page.arrayBuffer());
  const headers = new Headers(page.headers);
  headers.set('content-encoding', 'gzip');
  headers.set('content-length', String(bytes.length));
  return new Response(bytes, { status: page.status, headers });
}
