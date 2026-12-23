import { isHttpError } from '@sveltejs/kit';
import { expect, test } from 'vitest';
import { limitBody, readForm } from '#lib/server/body.ts';

const post = (body: BodyInit, headers: Record<string, string> = {}) =>
  new Request('http://localhost/', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    body,
    duplex: 'half'
  } as RequestInit);
const statusOf = async (request: Promise<Request>, read = readForm) => {
  try {
    await read(await request);
    return 'read';
  } catch (error) {
    return isHttpError(error) ? error.status : error;
  }
};
const stream = (...chunks: string[]) =>
  new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    }
  });

test('a body within the limit stays the same', async () => {
  const limited = await limitBody(post(stream('a=', '1&b', '=2')), 7);
  expect(limited.method).toBe('POST');
  expect([...(await readForm(limited))]).toEqual([
    ['a', '1'],
    ['b', '2']
  ]);
  const get = new Request('http://localhost/');
  expect(await limitBody(get, 0)).toBe(get);
});

test('a larger body fails with status 413, however it is read', async () => {
  expect(await statusOf(limitBody(post(stream('a=', '1&b', '=2')), 6))).toBe(413);
  expect(await statusOf(limitBody(post('a=1', { 'content-length': '7' }), 6))).toBe(413);
  // An announcement that is too small does not help.
  expect(await statusOf(limitBody(post('a=1&b=2', { 'content-length': '1' }), 6))).toBe(413);
  for (const read of [
    (request: Request) => request.json(),
    (request: Request) => request.text(),
    (request: Request) => request.arrayBuffer()
  ]) {
    expect(await statusOf(limitBody(post('123'), 2), read as typeof readForm)).toBe(413);
  }
});

test('a body that ends early or cannot be read is a wrong request', async () => {
  const failing = (reason: unknown) =>
    new ReadableStream({ start: (controller) => controller.error(reason) });
  expect(await statusOf(limitBody(post(failing(new Error('closed'))), 9))).toBe(400);
  // The way SvelteKit reports a body above BODY_SIZE_LIMIT.
  expect(await statusOf(limitBody(post(failing({ status: 413 })), 9))).toBe(413);
  const multipart = { 'content-type': 'multipart/form-data; boundary=x' };
  expect(await statusOf(limitBody(post('nothing', multipart), 9))).toBe(400);
});
