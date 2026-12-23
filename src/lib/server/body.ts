import { subscribe } from 'node:diagnostics_channel';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { error, isHttpError } from '@sveltejs/kit';

/** How long the rest of a request may still arrive after its answer. */
const REST_TIMEOUT = 10_000;

/** How long an answer waits for the rest of a body that is too large. */
const DISCARD_TIMEOUT = 2_000;

/**
 * The slowest connection that still works, in bytes per millisecond: 64 KB in 30 seconds, about
 * 17 kbit/s. Even the slow networks of old phones (EDGE) are usually several times faster.
 */
const MIN_SPEED = (64 * 1024) / 30_000;

/** Node itself gives a request no more time than this. */
const MAX_TIME = 300_000;

/**
 * Reads the body, or returns the status that explains why not: 413 if it is larger than the limit,
 * 408 if it takes too long. The rest of a body that is too large is read and forgotten for a short
 * time, because many programs only look at the answer once they have sent everything.
 */
async function readBody(
  body: ReadableStream<Uint8Array<ArrayBuffer>>,
  limit: number,
  announced: number
): Promise<Uint8Array<ArrayBuffer> | 408 | 413> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const late = Promise.withResolvers<'late'>();
  const stopAfter = (time: number) => setTimeout(() => late.resolve('late'), time);
  let isTooLarge = announced > limit;
  let timer = stopAfter(isTooLarge ? DISCARD_TIMEOUT : Math.min(limit / MIN_SPEED, MAX_TIME));
  const reader = body.getReader();
  try {
    for (;;) {
      const next = reader.read();
      const result = await Promise.race([next, late.promise]);
      if (result === 'late') {
        // Releasing the reader ends the read that is still waiting.
        next.catch(() => {});
        return isTooLarge ? 413 : 408;
      }
      if (result.done) return isTooLarge ? 413 : Buffer.concat(chunks);
      if (isTooLarge) continue;
      size += result.value.length;
      chunks.push(result.value);
      if (size > limit) {
        isTooLarge = true;
        chunks.length = 0;
        clearTimeout(timer);
        timer = stopAfter(DISCARD_TIMEOUT);
      }
    }
  } finally {
    clearTimeout(timer);
    // Not cancelled, because that would end the connection before the visitor gets an answer.
    reader.releaseLock();
  }
}

/**
 * Returns the same request with its body in memory. If the body is larger than the limit, reading
 * it fails with status 413. So nothing ever processes such a body, whatever the route does.
 */
export async function limitBody(request: Request, limit: number): Promise<Request> {
  if (!request.body) return request;
  // The announced size may be missing or wrong, so it can only reject.
  const announced = Number(request.headers.get('content-length'));
  const result = await readBody(request.body, limit, announced).catch((cause: unknown) =>
    // Either `BODY_SIZE_LIMIT` is even smaller, or the connection has ended.
    (Object(cause) as { status?: number }).status === 413 ? 413 : 400
  );
  const body =
    typeof result === 'number' ? new ReadableStream({ pull: () => error(result) }) : result;
  const { method, headers, signal, url } = request;
  // Node needs `duplex` for a stream. The types do not know it yet.
  const init: RequestInit & { duplex: 'half' } = { method, headers, signal, body, duplex: 'half' };
  return new Request(url, init);
}

/** Reads the form of a request. Ends with status 413, 408 or, if it is unreadable, 400. */
export async function readForm(request: Request): Promise<FormData> {
  try {
    return await request.formData();
  } catch (cause) {
    if (isHttpError(cause)) throw cause;
    error(400);
  }
}

/**
 * Ends the connection when the rest of a request takes too long to arrive after its answer.
 * SvelteKit reads and forgets that rest, so that the visitor gets the answer and not an error.
 */
export function endUnfinishedRequests(): void {
  subscribe('http.server.request.start', (message) => {
    const { request, response } = message as { request: IncomingMessage; response: ServerResponse };
    response.once('finish', () => {
      if (request.complete) return;
      const timer = setTimeout(() => request.socket.destroy(), REST_TIMEOUT);
      // Also comes when the connection ends. The connection itself may serve many more requests.
      request.once('close', () => clearTimeout(timer));
    });
  });
}
