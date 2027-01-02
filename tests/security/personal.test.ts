import { expect, test } from 'vitest';
import { hashToken, newToken } from '#lib/server/token.ts';
import { request } from '../http.ts';
import { ORIGIN, useParty } from '../party.ts';
import { personalOf } from '../personal.ts';
import { visibleText } from '../text.ts';

// What a personal link gives away, and to whom. An assertion that fails prints its values, so none
// of them contains a token.

const app = useParty(19);
const it = personalOf(app);
const { expected } = it;

/** Everything that the database contains, as text. */
const dump = async () => {
  const rows = await app.query<{ content: string }>(
    `select query_to_xml(format('select * from %I.%I', table_schema, table_name), true, false, '')::text as content
     from information_schema.tables where table_schema in ('public', 'drizzle')`
  );
  return rows.map(({ content }) => content).join('\n');
};
const prepare = async () => {
  const party = await expected.inviteWith('Nele Muster + Otto Muster');
  return { party, link: await it.create(party, 'Nele Muster') };
};
/** What chats read, by its name. */
const chatOf = (body: string) =>
  Object.fromEntries(
    [...body.matchAll(/<meta property="([^"]*)" content="([^"]*)"/g)].map(
      ([, name = '', content = '']) => [name, content] as const
    )
  );
const visit = (path: string, cookie = '', { method = 'GET', encoding = '' } = {}) =>
  request(app.port(), {
    ...{ method, path },
    headers: {
      ...{ 'accept-language': 'en', 'accept-encoding': encoding },
      ...(cookie && { cookie })
    }
  });

test('a personal link leads to the invitation with a protected cookie and without its token', async () => {
  const { party, link } = await prepare();
  for (const path of [`/p/${link.token}`, `/p/${link.token}/`]) {
    const answer = await app.get(path);
    expect(answer.status).toBe(303);
    expect(answer.headers.location).toBe(`${party.address}/personal`);
    expect(answer.headers['cache-control']).toContain('no-store');
    expect(answer.headers['referrer-policy']).toBe('origin');
    expect(answer.headers['x-robots-tag']).toContain('noindex');
    expect(answer.body.includes(link.token)).toBe(false);
    const [cookie = '', ...others] = answer.headers['set-cookie'] ?? [];
    expect(others).toEqual([]);
    expect(cookie.startsWith(`personal_token=${link.token}`)).toBe(true);
    for (const rule of ['HttpOnly', 'Secure', 'SameSite=Lax', `Path=${party.address}`]) {
      expect(cookie.includes(rule)).toBe(true);
    }
  }
  const page = await it.open(link);
  expect(page.status).toBe(200);
  expect(page.headers['cache-control']).toContain('no-store');
  expect(page.headers['referrer-policy']).toBe('origin');
  expect(page.headers['x-robots-tag']).toContain('noindex');
});

test('neither the database nor the log contains a token of a personal link', async () => {
  const { party, link } = await prepare();
  await app.get(`/p/${link.token}`);
  const sent = await it.respond(party, link, ['Nele Muster']);
  const form = (await app.get(it.base(party), party.cookie)).body;
  const key = /name="key" value="([^"]*)"/.exec(form)?.[1] ?? '';
  const state = /name="state" value="([^"]*)"/.exec(form)?.[1] ?? '';
  const file = await app.post(`${it.base(party)}/export`, { key, state }, party.cookie);
  const other = /\/p\/([\w-]{43})/.exec(file.body)?.[1] ?? '';
  expect([key.length, other.length]).toEqual([43, 43]);
  await app.get(`/p/${newToken()}`);
  const [stored, log] = [await dump(), app.output()];
  for (const token of [link.token, sent.token, key, other]) {
    expect(stored.includes(token)).toBe(false);
    expect(log.includes(token)).toBe(false);
  }
  expect(stored.includes(hashToken(link.token))).toBe(true);
  // Opening a link that exists or not is no event for the log.
  expect(log).not.toMatch(/\/p\//);
});

test('opening a link changes nothing, for a chat, for a guest and for the host', async () => {
  const { party, link } = await prepare();
  const seen = async () => {
    const pages = ['/host', '/host/personal', '/host/expected', '/host/missing'];
    const household = `/host/personal/household?id=${await it.idOf(party, 'Nele Muster')}`;
    const texts = [];
    for (const page of [...pages, household]) {
      texts.push(visibleText((await app.get(party.address + page, party.cookie)).body));
    }
    return texts;
  };
  const before = [await dump(), await seen()];
  for (const method of ['GET', 'HEAD']) {
    for (const cookie of ['', link.cookie]) {
      for (const path of [`/p/${link.token}`, `${party.address}/personal`]) {
        expect([200, 303]).toContain((await visit(path, cookie, { method })).status);
      }
    }
  }
  expect([await dump(), await seen()]).toEqual(before);
  const about = visibleText(
    (
      await app.get(
        `${it.base(party)}/household?id=${await it.idOf(party, 'Nele Muster')}`,
        party.cookie
      )
    ).body
  );
  expect(about).not.toMatch(/\bopened\b|\bsent\b|\bseen\b/);
});

test.each([
  ['without', false],
  ['with', true]
])(
  'a chat %s cookies shows title and picture of the open invitation, and no name',
  async (_, keeps) => {
    const { party, link } = await prepare();
    const first = await app.get(`/p/${link.token}`);
    const cookie = keeps ? link.cookie : '';
    let answer = await app.get(first.headers.location ?? '', cookie);
    if (answer.status === 303) answer = await app.get(answer.headers.location ?? '', cookie);
    expect(answer.status).toBe(200);
    const open = chatOf((await app.get(party.address)).body);
    const shown = chatOf(answer.body);
    expect(shown['og:title']).toBe('Party');
    for (const name of ['og:title', 'og:description', 'og:image']) {
      expect(shown[name]).toBe(open[name]);
    }
    expect(/<title>([^<]*)/.exec(answer.body)?.[1]).toBe('Party');
    const head = answer.body.slice(0, answer.body.indexOf('</head>'));
    expect(head).not.toMatch(/(Nele|Otto) Muster/);
    // The preview of a personal invitation names no other address, such as the open one.
    expect(shown['og:url']).toBe(keeps ? undefined : `${ORIGIN}${party.address}`);
  }
);

test('without a valid link, the page leads on in the same way, whatever exists', async () => {
  const { party, link } = await prepare();
  const draft = await app.invite({ status: 'draft' });
  const revoked = await it.create(party, 'Otto Muster');
  await it.revoke(party, 'Nele Muster');
  const other = await prepare();
  const unknown = { address: `/e/${'A'.repeat(party.publicId.length)}` };
  for (const page of ['', '/reply', '/reply/confirm', '/reply/delete', '/reply/deleted']) {
    for (const { address } of [party, draft, unknown]) {
      for (const cookie of [
        ...['', link.cookie, revoked.cookie, other.link.cookie, `personal_token=${newToken()}`],
        ...['personal_token=x', party.cookie]
      ]) {
        const { status, headers, body } = await app.get(`${address}/personal${page}`, cookie);
        expect([status, headers.location, body]).toEqual([303, address, '']);
        expect(headers['set-cookie']).toBeUndefined();
      }
    }
  }
  // A form is refused instead, and never counts as one of the open invitation.
  for (const { address } of [party, draft, unknown]) {
    const fields = { token: newToken(), name: 'Eve', status: 'yes' };
    const answer = await app.post(`${address}/personal`, fields, link.cookie);
    expect(answer.status).toBe(403);
    expect(visibleText(answer.body)).toContain('Nothing was saved.');
  }
  expect(await it.responses(party)).toEqual([]);
});

test('an address that no event can have is unknown, and no error for the log', async () => {
  const { link } = await prepare();
  for (const id of ['%E2%82%AC', 'a%0Ab', 'a%0D%0Ab', '%00', 'a%20b', '%F0%9F%8E%89']) {
    for (const page of ['', '/reply', '/reply/confirm', '/reply/delete', '/reply/deleted']) {
      for (const cookie of ['', link.cookie]) {
        for (const end of ['', '/__data.json']) {
          const { status, headers } = await app.get(`/e/${id}/personal${page}${end}`, cookie);
          expect(status).toBe(end ? 200 : 404);
          expect(headers.location).toBeUndefined();
        }
      }
      const answer = await app.post(`/e/${id}/personal${page}`, { id: 'x' }, link.cookie);
      expect([403, 404, 405]).toContain(answer.status);
    }
  }
  expect(app.output()).not.toMatch(/error/i);
});

test('the links of one device stand beside each other, and the last personal one counts', async () => {
  const party = await expected.inviteWith('Nele Muster\nZoe');
  const [nele, zoe] = [await it.create(party, 'Nele Muster'), await it.create(party, 'Zoe')];
  const guest = await app.respond(party.address, { name: 'Carla' });
  const all = `${zoe.cookie}; ${guest.cookie}; ${party.cookie}`;
  const text = async (page: string, cookie = all) =>
    visibleText((await app.get(party.address + page, cookie)).body);
  expect(await text('/personal')).toContain('Hello Zoe');
  expect(await text('/reply')).toContain('Carla');
  const open = await text('');
  expect(open).toContain('You have opened a personal link to this event on this device.');
  expect(open).not.toMatch(/Zoe|Nele/);
  expect(await text('', guest.cookie)).not.toContain('personal link');
  // Browsers replace the cookie, because each link writes the same one.
  expect(await text('/personal', nele.cookie)).toContain('Hello Nele Muster');
  await it.revoke(party, 'Zoe');
  expect(await text('')).not.toContain('personal link');
});

test('the page of a household is not compressed, because it contains what a guest has entered', async () => {
  const { party, link } = await prepare();
  for (const page of ['/personal', '/personal/reply']) {
    const answer = await visit(party.address + page, link.cookie, { encoding: 'gzip, br' });
    expect(answer.headers['content-encoding']).toBeUndefined();
    await it.respond(party, link, ['Nele Muster']);
  }
});

test('a link is created only by a form of the app, and only for this event', async () => {
  const { party } = await prepare();
  const other = await expected.inviteWith('Zoe');
  const zoe = await it.idOf(other, 'Zoe');
  const path = `${it.base(party)}/household`;
  for (const action of ['create', 'revoke']) {
    const fields = { token: newToken(), state: '' };
    // The household of somebody else looks like one that is gone.
    const answer = await app.post(`${path}?/${action}&id=${zoe}`, fields, party.cookie);
    expect([answer.status, answer.headers.location]).toEqual([303, expected.base(party)]);
    const foreign = await app.post(
      `${path}?/${action}&id=${await it.idOf(party, 'Nele Muster')}`,
      ...([fields, party.cookie, 'https://evil.example'] as const)
    );
    expect(foreign.status).toBe(403);
  }
  for (const query of ['', '?id=x', `?id=${zoe}`]) {
    expect((await app.get(path + query, party.cookie)).status).toBe(query.length > 5 ? 303 : 404);
  }
  expect([await it.validLinks(party), await it.validLinks(other)]).toEqual([1, 0]);
});

test('the hint at the form and the page about privacy say who sees the response', async () => {
  const { party, link } = await prepare();
  const note = 'Whoever has the personal link of the household can see this response, too';
  expect(visibleText((await it.open(link)).body)).toContain(note);
  expect(visibleText((await app.get(party.address)).body)).not.toContain(note);
  const first = await it.respond(party, link, ['Nele Muster']);
  const own = async () => visibleText((await app.get(`${party.address}/reply`, first.cookie)).body);
  expect(await own()).toContain(note);
  await it.revoke(party, 'Nele Muster');
  expect(await own()).not.toContain(note);
  const privacy = visibleText((await app.get('/privacy')).body);
  expect(privacy).toContain('personal_token');
  expect(privacy).toContain('Whoever has the personal link of a household sees its names');
});
