import { gunzipSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { acceptsGzip, compressPage } from './compression.ts';

test.each([
  [null, false],
  ['', false],
  ['gzip', true],
  ['GZIP', true],
  ['x-gzip', true],
  ['gzip, deflate, br, zstd', true],
  ['br', false],
  ['gzip;q=0', false],
  ['gzip; q=0.000', false],
  ['gzip ; Q=0.5', true],
  ['*', true],
  ['*;q=0', false],
  ['gzip;q=0, *', false],
  ['*;q=0, gzip', true],
  ['identity, gzip;q=0.5', false],
  ['identity;q=0.5, gzip', true],
  ['gzip;q=0.5, identity;q=0', true],
  ['gzip;q=high', false],
  ['notgzip', false]
])('reads what a browser accepts: %s', (header, expected) => {
  expect(acceptsGzip(header)).toBe(expected);
});

describe('a page', () => {
  const TEXT = '<p>Zoë 🎉</p>'.repeat(200);
  const page = (headers: Record<string, string> = {}, status = 200) =>
    new Response(TEXT, { status, headers: { 'content-type': 'text/html', ...headers } });

  test('is compressed, with its new length and everything else', async () => {
    const answer = await compressPage(page({ 'content-length': '1', 'x-test': 'a' }), 'gzip');
    const bytes = Buffer.from(await answer.arrayBuffer());
    expect(gunzipSync(bytes).toString()).toBe(TEXT);
    expect(answer.headers.get('content-encoding')).toBe('gzip');
    expect(answer.headers.get('content-length')).toBe(String(bytes.length));
    expect(answer.headers.get('vary')).toBe('Accept-Encoding');
    expect(answer.headers.get('x-test')).toBe('a');
  });

  test('stays as it is when the browser does not accept it, and says that this matters', async () => {
    const answer = await compressPage(page({ vary: 'Cookie' }), null);
    expect(await answer.text()).toBe(TEXT);
    expect(answer.headers.has('content-encoding')).toBe(false);
    expect(answer.headers.get('vary')).toBe('Cookie, Accept-Encoding');
  });

  test.each([
    ['that is compressed already', page({ 'content-encoding': 'br' })],
    ['with an error', page({}, 404)],
    ['that is no page', page({ 'content-type': 'application/json' })]
  ])('%s stays as it is', async (_, given) => {
    const before = given.headers.get('content-encoding');
    const answer = await compressPage(given, 'gzip');
    expect(await answer.text()).toBe(TEXT);
    expect(answer.headers.get('content-encoding')).toBe(before);
  });
});
