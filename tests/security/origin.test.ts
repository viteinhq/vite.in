import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { freePort, startApp } from '../app.ts';
import { usePostgres } from '../db/postgres.ts';
import { request, submit } from '../http.ts';

const ORIGIN = 'https://party.example';
const postgres = usePostgres(19);
let app: ReturnType<typeof startApp>;
let port: number;

beforeAll(async () => {
  port = await freePort();
  app = startApp({ ORIGIN, PORT: String(port), DATABASE_URL: await postgres.createDatabase() });
  await app.listening;
}, 180_000);

afterAll(() => app.stop());

// With a fixed paths.origin the server would ignore ORIGIN, and the image would fit one domain only.
test('the build contains no fixed origin', () => {
  const build = path.resolve(import.meta.dirname, '../../build/adapter-node.js');
  expect(readFileSync(build, 'utf8')).toContain('export const origin = undefined;');
});

// The home page accepts no form, so an accepted origin ends in "405 Method Not Allowed".
test('a form from the own origin gets past the origin check', async () => {
  expect((await submit(port, '/', {}, { origin: ORIGIN })).status).toBe(405);
});

test.each<[string, Record<string, string>]>([
  ['a foreign origin', { origin: 'https://evil.example' }],
  ['the own host, but http', { origin: 'http://party.example' }],
  ['the origin of a sandboxed page', { origin: 'null' }],
  ['no origin', {}],
  ['a matching Host header', { origin: 'https://evil.example', host: 'evil.example' }],
  [
    'matching forwarded headers',
    {
      origin: 'https://evil.example',
      'x-forwarded-host': 'evil.example',
      'x-forwarded-proto': 'https',
      forwarded: 'host=evil.example;proto=https'
    }
  ]
])('a form with %s is rejected', async (_, headers) => {
  expect((await submit(port, '/', {}, headers)).status).toBe(403);
});

// A request line may contain a full address instead of a path.
test.each([
  ['GET', 'fo://../'],
  ['GET', 'x://y/../healthz'],
  ['GET', `${ORIGIN}/`],
  ['POST', 'fo://../locale']
])('%s %s is rejected, because it changes the address of the app', async (method, path) => {
  const { status, headers, body } = await request(port, {
    method,
    path,
    // Matches the changed address, so that only the check of the address itself can reject it.
    headers: {
      origin: new URL(ORIGIN + path).origin,
      'content-type': 'application/x-www-form-urlencoded'
    },
    body: method === 'POST' ? 'locale=de-CH&page=/' : undefined
  });
  expect({ status, body }).toEqual({ status: 400, body: 'Bad Request' });
  expect(headers.location).toBeUndefined();
  expect(headers['set-cookie']).toBeUndefined();
});

test('the health check says nothing but the state', async () => {
  const { status, headers, body } = await request(port, { path: '/healthz' });
  expect({ status, body }).toEqual({ status: 200, body: 'ok' });
  expect(headers['cache-control']).toBe('no-store');
});
