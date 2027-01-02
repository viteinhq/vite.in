import { gunzipSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { hashToken } from '#lib/server/token.ts';
import { request } from '../http.ts';
import { answersTo, ORIGIN, useParty } from '../party.ts';

// Only the page of an invitation is compressed. It contains no secret that lasts.

const app = useParty(19);
const QUESTIONS = [{ label: 'How do you travel?' }];

const get = (path: string, cookie = '', { method = 'GET', encoding = 'gzip, br' } = {}) =>
  request(app.port(), {
    ...{ method, path },
    headers: {
      ...{ 'accept-language': 'en', 'accept-encoding': encoding },
      ...(cookie && { cookie })
    }
  });
const textOf = ({ headers, bytes }: Awaited<ReturnType<typeof get>>) =>
  (headers['content-encoding'] === 'gzip' ? gunzipSync(bytes) : bytes).toString('utf8');
const tokenIn = (text: string) => /name="token" value="([^"]+)"/.exec(text)?.[1];

test('the page of an invitation contains only a token that is new each time', async () => {
  const party = await app.invite({}, QUESTIONS);
  const fields = answersTo(party.questions, 'With a hidden train');
  // Random values contain no dot, so they never look like this name by chance.
  const name = 'Mia.Hidden';
  const guest = await app.respond(party.address, { name, note: 'A hidden note', ...fields });
  expect(guest.status).toBe(303);
  expect(textOf(await get(`${party.address}/reply`, guest.cookie))).toContain(name);
  const states = {
    ...{ nobody: '', guest: guest.cookie, host: party.cookie },
    both: `${guest.cookie}; ${party.cookie}`
  };
  const seen = new Set<string>();
  const load = async (cookie: string, path = party.address) => {
    const answer = await get(path, cookie);
    expect(answer.status).toBe(200);
    expect(answer.headers['content-encoding']).toBe('gzip');
    const text = textOf(answer);
    // Compared like this, so that a failure prints no token.
    for (const { token } of [party, guest]) {
      expect(text.includes(token)).toBe(false);
      expect(text.includes(hashToken(token).toString())).toBe(false);
    }
    expect(text.includes(guest.id)).toBe(false);
    for (const word of ['A hidden', name]) expect(text).not.toContain(word);
    return text;
  };
  for (const cookie of Object.values(states)) {
    for (let times = 0; times < 2; times++) seen.add(tokenIn(await load(cookie)) ?? '');
  }
  expect(seen.has('')).toBe(false);
  expect(seen.size).toBe(8);
  for (const changes of [
    { responsesClosedAt: new Date() },
    { startsAt: new Date(Date.now() - 1000) },
    { status: 'cancelled' as const }
  ]) {
    await app.set(party, changes);
    for (const cookie of Object.values(states)) await load(cookie, `${party.address}?a=b`);
  }
});

test('every other page and every answer to a form stays uncompressed', async () => {
  const party = await app.invite({}, QUESTIONS);
  const guest = await app.respond(party.address);
  const draft = await app.invite({ status: 'draft' });
  const both = `${guest.cookie}; ${party.cookie}`;
  const pages = [
    ...[
      ...['/reply', '/reply/delete', '/host', '/host/edit', '/host/questions', '/host/delete'],
      ...['/host/image', '/host/guests', '/host/guests/export', '/host/guests/certain'],
      ...['/host/print/card', '/host/print/sheet', '/host/cancel', '/host/missing'],
      '/host/copy'
    ].map((page) => [party.address + page, both]),
    [`${party.address}/__data.json`, both],
    [`${draft.address}/host/preview`, draft.cookie],
    ['/', ''],
    ['/new?form=00000000-0000-4000-8000-000000000000', '']
  ];
  for (const [path = '', cookie] of pages) {
    const { status, headers } = await get(path, cookie);
    expect({ path: path.replace(/^\/e\/[^/]+/, ''), status }).toMatchObject({ status: 200 });
    expect(headers['content-encoding']).toBeUndefined();
  }
  // Leads a host to the preview, and is an unknown page for everybody else.
  expect((await get(draft.address, draft.cookie)).status).toBe(303);
  expect((await get(draft.address)).headers['content-encoding']).toBeUndefined();
  const rejected = await request(app.port(), {
    ...{ method: 'POST', path: party.address, body: 'token=x' },
    headers: {
      ...{ origin: ORIGIN, accept: 'text/html', 'accept-encoding': 'gzip' },
      'content-type': 'application/x-www-form-urlencoded'
    }
  });
  expect(rejected.status).toBe(400);
  expect(rejected.headers['content-encoding']).toBeUndefined();
  const failed = await request(app.port(), {
    ...{ method: 'POST', path: party.address },
    body: new URLSearchParams({ token: 'a'.repeat(43), name: '' }).toString(),
    headers: {
      ...{ origin: ORIGIN, accept: 'text/html', 'accept-encoding': 'gzip' },
      'content-type': 'application/x-www-form-urlencoded'
    }
  });
  expect(failed.headers['content-encoding']).toBeUndefined();
});

test('the length is right for every method, and browsers can refuse', async () => {
  const { address } = await app.invite({ description: 'Zoë 🎉 '.repeat(500) });
  const answer = await get(address);
  expect(answer.headers['content-length']).toBe(String(answer.bytes.length));
  expect(answer.headers.vary).toMatch(/Accept-Encoding/);
  const head = await get(address, '', { method: 'HEAD' });
  expect(head.status).toBe(200);
  expect(head.bytes).toHaveLength(0);
  expect(head.headers['content-encoding']).toBe('gzip');
  // The token differs, so the length does by a few bytes.
  expect(Number(head.headers['content-length']) / answer.bytes.length).toBeCloseTo(1, 1);

  for (const encoding of ['identity', 'gzip;q=0, *;q=0.5', 'br']) {
    const plain = await get(address, '', { encoding });
    expect(plain.headers['content-encoding']).toBeUndefined();
    expect(plain.headers.vary).toMatch(/Accept-Encoding/);
    expect(plain.body).toContain('</html>');
  }
});
