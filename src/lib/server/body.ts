import { subscribe } from 'node:diagnostics_channel';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { error, isHttpError } from '@sveltejs/kit';

/** How long the rest of a request may still arrive after its answer. */
const REST_TIMEOUT = 10_000;

/** How long an answer waits for the rest of a body that is too large. */
const DISCARD_TIMEOUT = 2_000;

/**
 * Reads the body. Undefined if it is larger than the limit. The rest is then read and forgotten
 * for a short time, because many programs only look at the answer once they have sent everything.
 */
async function readBody(
  body: ReadableStream<Uint8Array<ArrayBuffer>>,
  limit: number,
  announced: number
): Promise<Uint8Array<ArrayBuffer> | undefined> {
  let chunks: Uint8Array[] | undefined = announced > limit ? undefined : [];
  let size = 0;
  let timer: NodeJS.Timeout | undefined;
  let timeout: Promise<{ done: true; value?: undefined }> | undefined;
  const reader = body.getReader();
  try {
    for (;;) {
      if (!chunks) {
        timeout ??= new Promise((resolve) => {
          timer = setTimeout(resolve, DISCARD_TIMEOUT, { done: true });
        });
      }
      const next = reader.read();
      const { done, value } = await (timeout ? Promise.race([next, timeout]) : next);
      if (done) {
        // Releasing the reader ends a read that is still waiting.
        next.catch(() => {});
        return chunks && Buffer.concat(chunks);
      }
      size += value.length;
      if (size > limit) chunks = undefined;
      chunks?.push(value);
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
  const announced = Number(request.headers.get('content-length'));
  let body: BodyInit | undefined;
  let status = 413;
  try {
    // The announced size may be missing or wrong, so it can only reject.
    body = await readBody(request.body, limit, announced);
  } catch (cause) {
    // Either `BODY_SIZE_LIMIT` is even smaller, or the connection has ended.
    if ((Object(cause) as { status?: number }).status !== 413) status = 400;
  }
  body ??= new ReadableStream({ pull: () => error(status) });
  const { method, headers, signal, url } = request;
  // Node needs `duplex` for a stream. The types do not know it yet.
  const init: RequestInit & { duplex: 'half' } = { method, headers, signal, body, duplex: 'half' };
  return new Request(url, init);
}

/** Reads the form of a request. Ends with status 413 if it is too large and 400 if unreadable. */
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
      const { socket } = request;
      const timer = setTimeout(() => socket.destroy(), REST_TIMEOUT);
      request.once('end', () => clearTimeout(timer));
      socket.once('close', () => clearTimeout(timer));
    });
  });
}
