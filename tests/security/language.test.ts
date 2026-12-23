import { afterAll, beforeAll, expect, test } from 'vitest';
import { freePort, startApp } from '../app.ts';
import { usePostgres } from '../db/postgres.ts';
import { request, submit } from '../http.ts';

const ORIGIN = 'https://party.example';
const postgres = usePostgres(19);
let app: ReturnType<typeof startApp>;
let port: number;
let database: string;

beforeAll(async () => {
  port = await freePort();
  database = await postgres.createDatabase();
  app = startApp({ ORIGIN, PORT: String(port), DATABASE_URL: database });
  await app.listening;
}, 180_000);

afterAll(() => app.stop());

const choose = (fields: Record<string, string>, origin = ORIGIN) =>
  submit(port, '/locale', fields, { origin, accept: 'text/html' });
const cookies = async (page: string) =>
  (await choose({ locale: 'de-CH', page })).headers['set-cookie'];

test.each([
  ['/?a=b', `${ORIGIN}/?a=b`],
  ['/e/abc/reply', `${ORIGIN}/e/abc/reply`],
  // As a path alone, this would lead to evil.example.
  ['/.//evil.example', `${ORIGIN}//evil.example`]
])('choosing a language leads back to %s', async (page, location) => {
  const { status, headers } = await choose({ locale: 'de-CH', page });
  expect({ status, location: headers.location }).toEqual({ status: 303, location });
});

test.each([
  'https://evil.example/',
  '//evil.example',
  '/\\evil.example',
  'http://party.example/',
  'https://party.example@evil.example/',
  'javascript:alert(1)',
  'https://'
])('choosing a language never leads to %s', async (page) => {
  const { status, headers } = await choose({ locale: 'de-CH', page });
  expect(status).toBe(400);
  expect(headers.location).toBeUndefined();
  expect(headers['set-cookie']).toBeUndefined();
});

test.each<Record<string, string>>([
  { page: '/' },
  { page: '/', locale: 'fr' },
  { page: '/', locale: 'de-CH; Domain=example' },
  { locale: 'de-CH' }
])('the incomplete or unknown choice %j is rejected', async (fields) => {
  const { status, headers } = await choose(fields);
  expect(status).toBe(400);
  expect(headers['set-cookie']).toBeUndefined();
});

test.each(['blob:', 'blob:x:'])(
  'a page has to be an address of the web, not %s',
  async (scheme) => {
    const page = `${scheme}${ORIGIN}/`;
    const { status, headers } = await choose({ locale: 'de-CH', page });
    expect(status).toBe(400);
    expect(headers['set-cookie']).toBeUndefined();
    expect(headers.location).toBeUndefined();
  }
);

test('the address of the form itself is no page', async () => {
  const { status, headers } = await request(port, { path: '/locale' });
  expect(status).toBe(404);
  expect(headers['set-cookie']).toBeUndefined();
});

test('another website cannot change the language', async () => {
  const { status, headers } = await choose({ locale: 'de-CH', page: '/' }, 'https://evil.example');
  expect(status).toBe(403);
  expect(headers['set-cookie']).toBeUndefined();
});

test('the cookie is protected and belongs to one invitation or to all other pages', async () => {
  const rules = ['Max-Age=34560000', 'HttpOnly', 'Secure', 'SameSite=Lax'];
  const parse = (header: string[] | undefined) => header?.map((line) => line.split('; ').sort());
  expect(parse(await cookies('/'))).toEqual([['locale=de-CH', 'Path=/', ...rules].sort()]);
  expect(parse(await cookies('/e/abc/host'))).toEqual([
    ['locale=de-CH', 'Path=/', ...rules].sort()
  ]);
  expect(parse(await cookies('/e/abc/reply'))).toEqual([
    ['invitation_locale=de-CH', 'Path=/e/abc', ...rules].sort()
  ]);
});

test('a manipulated cookie or header never reaches the page', async () => {
  const { body, headers } = await request(port, {
    headers: { cookie: 'locale="><script>', 'accept-language': '"><script>' }
  });
  expect(body).toContain('<html lang="en-GB">');
  expect(body).not.toContain('"><script>');
  expect(headers.vary).toBe('Cookie, Accept-Language');
});

// Comes last, because it breaks the database.
test('after a database error the page still appears, and the log hides the invitation', async () => {
  await postgres.run(database, 'drop table event cascade');
  for (const [path, expected] of [
    ['/e/secret-invitation/nothing', 404],
    ['/e/secret-invitation', 500]
  ] as const) {
    const { status, body } = await request(port, { path, headers: { 'accept-language': 'de' } });
    expect(status).toBe(expected);
    expect(body).toContain('<html lang="de-CH">');
  }
  expect(app.output()).toContain('The language of an event is unknown (code 42P01)');
  expect(app.output()).not.toContain('secret-invitation');
});
