import { randomUUID } from 'node:crypto';
import { connect, type Socket } from 'node:net';
import { describe, expect, test } from 'vitest';
import { stateOfPeople } from '#lib/server/expected-state.ts';
import { expectedOf } from '../expected.ts';
import { request } from '../http.ts';
import { ORIGIN, useParty } from '../party.ts';
import { visibleText } from '../text.ts';

// The list of expected guests belongs to the host alone. These are requests that no page of the app
// would send.

const app = useParty(19);
const it = expectedOf(app);
const TOO_MUCH = 'x'.repeat(20_000);
const LIST = 'Hidden Ada + Hidden Ben (Kind)\nHidden Cem';

/** Every page and every form, with what a form of the host would contain. */
async function everything(party: Awaited<ReturnType<typeof app.invite>>) {
  const { household, id, state } = await it.person(party, 'Hidden Ada');
  const other = await it.person(party, 'Hidden Cem');
  const key = randomUUID();
  const fields = {
    ...{ ...it.peopleFields(household.people), state, key, list: 'Foreign', household: 'Foreign' },
    ...{ name_new: 'Foreign', person: id, other: `${other.household.id}.${other.state}` },
    [`name_${id}`]: 'Foreign'
  };
  const one = `id=${household.id}`;
  return {
    fields,
    pages: [
      ...['', '/add', '/export', `/household?${one}`, `/remove?${one}`, `/remove?person=${id}`],
      ...[`/household?id=${randomUUID()}`, `/remove?id=${randomUUID()}`, '/household', '/remove']
    ],
    forms: [
      ...['', '/add?/preview', '/add?/edit', '/add?/save', `/remove?${one}`],
      ...[`/remove?person=${id}`, '/remove', '/household?/people'],
      ...['people', 'add', 'merge', 'split'].map((name) => `/household?/${name}&${one}`)
    ]
  };
}

describe('list, download and every form', () => {
  test('do not exist for guests, other hosts and strangers', async () => {
    const [party, other] = [await it.inviteWith(LIST), await it.inviteWith('Somebody')];
    const draft = await it.inviteWith(LIST, { status: 'draft' });
    const guest = await app.respond(party.address, { name: 'Hidden Ada' });
    const { fields, pages, forms } = await everything(party);
    const unknown = '/e/aaaaaaaaaaaaaaaa';
    const main = (body: string) => body.slice(body.indexOf('<main'), body.indexOf('</main>'));
    const nothing = main((await app.get(`${unknown}/host/expected`)).body);
    expect(nothing).toContain('Page not found');
    // A file has no page of its own.
    const noFile = (await app.get(`${unknown}/host/expected/export`)).body;
    for (const cookie of [
      ...['', 'host_token=', 'host_token=x', other.cookie, guest.cookie],
      ...[`host_token=${guest.token}`, `response_token=${party.token}`]
    ]) {
      const session = `${cookie}; response_token=${guest.token}`;
      for (const [index, address] of [party.address, draft.address, unknown].entries()) {
        for (const page of pages) {
          const answer = await app.get(`${address}/host/expected${page}`, session);
          expect({ index, page, status: answer.status }).toEqual({ index, page, status: 404 });
          expect(answer.headers['content-disposition']).toBeUndefined();
          expect(answer.body.includes('Hidden')).toBe(false);
          // The same page as for an event that has never existed.
          if (page === '/export') expect(answer.body).toBe(noFile);
          else expect(main(answer.body)).toBe(nothing);
        }
        for (const form of forms) {
          const answer = await app.post(`${address}/host/expected${form}`, fields, session);
          expect({ index, form, status: answer.status }).toEqual({ index, form, status: 404 });
          expect(main(answer.body)).toBe(nothing);
        }
      }
    }
    expect(await it.list(party)).toEqual(['Hidden Ada + Hidden Ben*', 'Hidden Cem']);
    expect(await it.list(draft)).toHaveLength(2);
    expect(await it.list(other)).toEqual(['Somebody']);
  });

  test('never reach the people of another event', async () => {
    const [party, other] = [await it.inviteWith('Ada\nCem'), await it.inviteWith(LIST)];
    const { household, id, state } = await it.person(other, 'Hidden Ada');
    const own = await it.person(party, 'Ada');
    const pages = [
      `household?id=${household.id}`,
      `remove?id=${household.id}`,
      `remove?person=${id}`
    ];
    for (const page of pages) {
      const { headers, body } = await app.get(`${it.base(party)}/${page}`, party.cookie);
      // The same answer as for somebody who has never existed.
      expect(headers.location).toBe(it.base(party));
      expect(headers['set-cookie']?.join()).toContain('host_done=gone');
      expect(body.includes('Hidden')).toBe(false);
    }
    const fields = {
      ...{ ...it.peopleFields(household.people), [`name_${id}`]: 'Foreign' },
      ...{ name_new: 'Foreign', person: id, other: `${own.household.id}.${own.state}` }
    };
    for (const name of ['people', 'add', 'merge', 'split'] as const) {
      const answer = await it.edit(party, household.id, name, fields);
      // What was typed comes back, and the page says that there is no such household.
      const isTyped = name === 'people' || name === 'add';
      expect({ name, status: answer.status }).toEqual({ name, status: isTyped ? 409 : 303 });
      if (isTyped) {
        const nobody = await it.edit(party, randomUUID(), name, fields);
        const main = (body: string) => body.slice(body.indexOf('<main'), body.indexOf('</main>'));
        expect(main(answer.body)).toBe(main(nobody.body));
      }
    }
    // Also not when only the other half of a form belongs to another event.
    const mixed = { state: own.state, other: `${household.id}.${state}`, person: id };
    for (const name of ['merge', 'split'] as const) {
      expect((await it.edit(party, own.household.id, name, mixed)).status).toBe(303);
    }
    const names = { ...it.peopleFields(own.household.people), [`name_${id}`]: 'Foreign' };
    expect((await it.edit(party, own.household.id, 'people', names)).status).toBe(409);
    await it.remove(party, `id=${household.id}`, state);
    await it.remove(party, `person=${id}`, state);
    expect(await it.list(other)).toEqual(['Hidden Ada + Hidden Ben*', 'Hidden Cem']);
    expect(await it.list(party)).toEqual(['Ada', 'Cem']);
  });

  test('accept no other ID and no other key than the app writes', async () => {
    const party = await it.inviteWith('Ada');
    const { household, state } = await it.person(party, 'Ada');
    const wrong = ['', 'x', "' or 1=1", `${household.id}x`, household.id.toUpperCase(), '\0'];
    for (const value of [...wrong, TOO_MUCH]) {
      const id = encodeURIComponent(value);
      const keyed = [
        await app.post(it.base(party), { key: value, household: 'Ben' }, party.cookie),
        await it.paste(party, 'Ben', { key: value }),
        await it.paste(party, 'Ben', { key: value }, 'preview')
      ];
      expect(keyed.map(({ status }) => status)).toEqual([400, 400, 400]);
      const merged = await it.edit(party, household.id, 'merge', { state, other: value });
      expect(merged.status).toBe(400);
      const split = await it.edit(party, household.id, 'split', { state, person: value });
      expect(split.status).toBe(400);
      if (value === TOO_MUCH) continue;
      for (const page of [`/household?id=${id}`, `/remove?id=${id}`, `/remove?person=${id}`]) {
        expect((await app.get(it.base(party) + page, party.cookie)).status).toBe(404);
      }
      expect((await it.remove(party, `id=${id}`, state)).status).toBe(404);
      expect((await it.edit(party, id, 'people', { state })).status).toBe(404);
    }
    // A state that is no text of the app is only another state.
    for (const value of ['', '\0', TOO_MUCH]) {
      expect((await it.remove(party, `id=${household.id}`, value)).status).toBe(409);
    }
    expect(await it.list(party)).toEqual(['Ada']);
  });

  test('change nothing without a form of the app', async () => {
    const party = await it.inviteWith(LIST);
    const before = await it.households(party);
    const { fields, pages, forms } = await everything(party);
    const query = new URLSearchParams(fields).toString();
    for (const page of [...pages, ...forms]) {
      const path = `${it.base(party)}${page}${page.includes('?') ? '&' : '?'}${query}`;
      for (const method of ['GET', 'HEAD', 'DELETE', 'PUT', 'PATCH']) {
        await request(app.port(), {
          method,
          path,
          headers: { cookie: party.cookie, origin: ORIGIN }
        });
      }
    }
    for (const form of forms) {
      for (const origin of ['https://other.example', 'null']) {
        const answer = await app.post(it.base(party) + form, fields, party.cookie, origin);
        expect(answer.status).toBe(403);
      }
    }
    expect(await it.households(party)).toEqual(before);
  });
});

describe('the names', () => {
  test('appear nowhere but for the host', async () => {
    const party = await it.inviteWith(LIST);
    const guest = await app.respond(party.address, { name: 'Ada' });
    const entered = await app.enter(party, { name: 'Rosa' });
    expect(entered.status).toBe(303);
    const invitation = await app.get(party.address);
    // Previews in chats, and the pages for everybody and for a guest, as pages and as data.
    const addresses = [
      ...['', '/__data.json', '/calendar.ics', '/reply', '/reply/__data.json', '/reply/confirm'],
      ...['/reply/delete', '?status=yes', '/host/expected/__data.json']
    ];
    const image = /content="https:\/\/party\.example(\/e\/[^"]+\.jpg)"/.exec(invitation.body)?.[1];
    const pages = [
      ...addresses.map((address) => party.address + address),
      ...(image ? [image] : []),
      '/',
      `/h/${'A'.repeat(43)}`
    ];
    for (const path of pages) {
      for (const cookie of ['', guest.cookie]) {
        for (const agent of ['Mozilla/5.0', 'WhatsApp/2.23', 'facebookexternalhit/1.1']) {
          const { body, headers } = await request(app.port(), {
            ...{ path, headers: { cookie, 'user-agent': agent, 'accept-language': 'de' } }
          });
          expect({ path, found: /Hidden/.test(body + JSON.stringify(headers)) }).toEqual({
            ...{ path, found: false }
          });
        }
      }
    }
    // Neither whether somebody is on the list: a response of theirs gets the same answer.
    const answers = [
      await app.respond(party.address, { name: 'Hidden Ada' }),
      await app.respond(party.address, { name: 'Somebody else' })
    ].map(({ status, answer }) => ({ status, location: answer.headers.location }));
    expect(answers[0]).toEqual(answers[1]);

    // The host finds them here, and not on the pages about the event and its responses.
    expect((await app.get(it.base(party), party.cookie)).body).toContain('Hidden Cem');
    for (const path of ['', '/guests/answers', '/print/card', '/edit']) {
      const { status, body } = await app.get(`${party.address}/host${path}`, party.cookie);
      expect({ path, status, found: body.includes('Hidden') }).toEqual({
        ...{ path, status: 200, found: false }
      });
    }
  });

  test('stay out of addresses, cookies and the log', async () => {
    const party = await it.inviteWith(LIST);
    const { household, id, state } = await it.person(party, 'Hidden Ada');
    const cem = await it.person(party, 'Hidden Cem');
    const answers = [
      await it.paste(party, 'Hidden Dora', {}, 'preview'),
      await it.paste(party, 'Hidden Dora +'),
      await it.paste(party, 'Hidden Dora'),
      await it.edit(party, household.id, 'people', { state: 'x', [`name_${id}`]: 'Hidden Eva' }),
      await it.edit(party, household.id, 'split', { state, person: id }),
      await it.edit(party, cem.household.id, 'add', { state: cem.state, name_new: 'Hidden Fay' }),
      await it.remove(party, `id=${household.id}`, state),
      await it.download(party)
    ];
    expect(answers.map(({ status }) => status)).toEqual([
      ...[200, 400, 303, 409, 303, 303, 409, 200]
    ]);
    for (const { headers } of answers) {
      expect(JSON.stringify(headers).includes('Hidden')).toBe(false);
    }
    expect(app.output().includes('Hidden')).toBe(false);
    expect(app.output().includes(party.token)).toBe(false);
  });

  test('are only text, whatever they contain', async () => {
    const code = '<script>alert(1)</script>"\'><img src=x onerror=alert(1)>';
    const party = await it.inviteWith(`${code}\nBen`, { title: 'Hidden title' });
    const { household } = await it.person(party, code);
    const pages = [
      await app.get(it.base(party), party.cookie),
      await app.get(`${it.base(party)}/household?id=${household.id}`, party.cookie),
      await app.get(`${it.base(party)}/remove?id=${household.id}`, party.cookie),
      await it.paste(party, code, {}, 'preview'),
      await it.paste(party, `${code}\n${code} +`),
      await it.paste(party, `</textarea>${code}`, {}, 'edit')
    ];
    for (const { body, headers } of pages) {
      expect(body).not.toMatch(/<script>alert|<img src=x/);
      expect(body).toContain('&lt;script>alert(1)');
      expect(headers['content-security-policy']).toContain("default-src 'none'");
      expect(headers['cache-control']).toBe('no-store');
      // The text may contain anything, and the page the link of nobody.
      expect(headers['content-encoding']).toBeUndefined();
      expect(body.includes(party.token)).toBe(false);
    }
    // Browsers save the file, and its name says nothing.
    const { headers, body } = await it.download(party);
    expect(headers).toMatchObject({
      'content-type': 'text/plain; charset=utf-8',
      'content-disposition': 'attachment; filename="expected-guests.txt"',
      ...{ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
    });
    expect(body).toBe(`${code}\nBen\n`);
  });
});

describe('a link that is no longer valid', () => {
  test.each([
    ['revoked', 'update host_link set revoked_at = now() where event_id = $1'],
    ['of an event that is due', 'update event set delete_after = now() where id = $1'],
    ['of a deleted event', 'delete from event where id = $1']
  ])('reads and changes nothing any more: %s', async (_, query) => {
    const party = await it.inviteWith(LIST);
    const { fields, pages, forms } = await everything(party);
    await app.query(query, [party.id]);
    for (const page of pages) {
      const { status, body } = await app.get(it.base(party) + page, party.cookie);
      expect({ page, status, found: body.includes('Hidden') }).toEqual({
        ...{ page, status: 404, found: false }
      });
    }
    for (const form of forms) {
      const { status } = await app.post(it.base(party) + form, fields, party.cookie);
      expect({ form, status }).toEqual({ form, status: 404 });
    }
  });
});

test('what an earlier step has shown never counts, only the text', async () => {
  const party = await app.invite();
  const made = {
    ...{ key: randomUUID(), list: 'Ada' },
    ...{ households: '[{"line":1,"people":[{"name":"Foreign"}]}]', preview: 'Foreign' },
    ...{ event_id: randomUUID(), entry_line: '9', position: '-1' }
  };
  const answer = await app.post(`${it.base(party)}/add?/save`, made, party.cookie);
  expect(answer.status).toBe(303);
  expect(await it.list(party)).toEqual(['Ada']);
  // Too many fields of people are refused like every other form.
  const fields = Object.fromEntries(
    Array.from({ length: 101 }, (_, index) => [`name_${randomUUID()}`, `Foreign ${index}`])
  );
  const { household } = await it.person(party, 'Ada');
  const sent = { ...fields, state: stateOfPeople(household.people) };
  expect((await it.edit(party, household.id, 'people', sent)).status).toBe(413);
  const some = Object.fromEntries(Object.entries(fields).slice(0, 90));
  const all = { ...it.peopleFields(household.people), ...some };
  const refused = await it.edit(party, household.id, 'people', all);
  expect(refused.status).toBe(409);
  expect(visibleText(refused.body)).not.toContain('Foreign');
  expect(await it.list(party)).toEqual(['Ada']);
});

describe('a list with more than 64 KB', { timeout: 120_000 }, () => {
  const KB = 1024;
  const PLACES = 4;
  const path = (party: { address: string }) => `${party.address}/host/expected/add?/preview`;
  const pause = (time: number) => new Promise((resolve) => setTimeout(resolve, time));
  /** A form with exactly this size, whose text is one name. A plus sign means a space. */
  const formOf = (size: number) => {
    const start = `key=${randomUUID()}&list=Ada`;
    return start + '+'.repeat(size - start.length);
  };
  const headersOf = (cookie: string) => ({
    ...{ cookie, origin: ORIGIN, accept: 'text/html', 'accept-language': 'en' },
    'content-type': 'application/x-www-form-urlencoded'
  });
  const send = (
    party: { address: string },
    size: number,
    cookie: string,
    more: Record<string, string> = {}
  ) =>
    request(app.port(), {
      ...{ method: 'POST', path: path(party), body: formOf(size) },
      headers: { ...headersOf(cookie), ...more }
    });
  const CHUNKED = { 'transfer-encoding': 'chunked' };
  /** Announces a form and sends only its first bytes. Without a size, as a stream. */
  const begin = (party: { address: string }, cookie: string, size?: number) => {
    const socket = connect(app.port(), '127.0.0.1');
    socket.on('error', () => {});
    const length = size ? `content-length: ${size}` : 'transfer-encoding: chunked';
    const headers = Object.entries(headersOf(cookie)).map(([name, value]) => `${name}: ${value}`);
    const lines = [`POST ${path(party)} HTTP/1.1`, 'host: party.example', ...headers, length];
    socket.write(`${lines.join('\r\n')}\r\n\r\n${size ? 'key=' : '4\r\nkey=\r\n'}`);
    return socket;
  };
  const answered = async (sending: Promise<unknown>, time: number) =>
    Promise.race([sending.then(() => 'answered'), pause(time).then(() => 'waiting')]);
  const end = (sockets: Socket[]) => sockets.forEach((socket) => socket.destroy());

  test('is only read for the host of this event', async () => {
    const [party, other] = [await app.invite(), await app.invite()];
    const revoked = await app.invite();
    await app.query('update host_link set revoked_at = now() where event_id = $1', [revoked.id]);
    const guest = await app.respond(party.address, { name: 'Ada' });
    const unknown = { address: '/e/aaaaaaaaaaaaaaaa' };
    const main = (body: string) => body.slice(body.indexOf('<main'), body.indexOf('</main>'));
    const nothing = async (size: number) => main((await send(unknown, size, '')).body);
    const [small, large] = [await nothing(64 * KB), await nothing(64 * KB + 1)];
    for (const [to, cookie] of [
      ...['', 'host_token=x', other.cookie, guest.cookie, `host_token=${guest.token}`].map(
        (cookie) => [party, cookie] as const
      ),
      ...[party.cookie, ''].map((cookie) => [unknown, cookie] as const),
      [revoked, revoked.cookie] as const
    ]) {
      for (const more of [{}, CHUNKED]) {
        const fits = await send(to, 64 * KB, cookie, more);
        expect({ status: fits.status, same: main(fits.body) === small }).toEqual({
          ...{ status: 404, same: true }
        });
        for (const size of [64 * KB + 1, 400 * KB]) {
          const answer = await send(to, size, cookie, more);
          expect({ status: answer.status, same: main(answer.body) === large }).toEqual({
            ...{ status: 413, same: true }
          });
        }
      }
    }
    for (const more of [{}, CHUNKED]) {
      expect((await send(party, 512 * KB, party.cookie, more)).status).toBe(200);
      expect((await send(party, 512 * KB + 1, party.cookie, more)).status).toBe(413);
    }
    // Other methods have nothing to read.
    const put = await request(app.port(), {
      ...{ method: 'PUT', path: path(party), body: formOf(100 * KB) },
      headers: headersOf(party.cookie)
    });
    expect([403, 405, 413]).toContain(put.status);
  });

  test('waits for its turn, and whoever leaves makes room', async () => {
    const party = await app.invite();
    // Nobody else takes a place.
    const strangers = Array.from({ length: 8 }, () => begin(party, '', 200 * KB));
    const hanging = Array.from({ length: PLACES }, (_, index) =>
      begin(party, party.cookie, index % 2 === 0 ? 200 * KB : undefined)
    );
    const waiting = begin(party, party.cookie, 200 * KB);
    await pause(500);
    const sending = send(party, 200 * KB, party.cookie);
    // A usual list never waits, nor does one that is refused anyway.
    expect((await it.paste(party, 'Ada + Ben')).status).toBe(303);
    expect((await send(party, 64 * KB, party.cookie)).status).toBe(200);
    expect((await send(party, 513 * KB, party.cookie)).status).toBe(413);
    waiting.destroy();
    expect(await answered(sending, 1_500)).toBe('waiting');
    end(hanging);
    expect((await sending).status).toBe(200);
    end(strangers);
    // All places are free again.
    const next = await Promise.all(
      Array.from({ length: 3 * PLACES }, () => send(party, 200 * KB, party.cookie))
    );
    expect(next.map(({ status }) => status)).toEqual(Array(3 * PLACES).fill(200));
  });

  test('is asked to come again when it has waited too long', async () => {
    const party = await app.invite();
    const hanging = Array.from({ length: PLACES }, () => begin(party, party.cookie, 200 * KB));
    await pause(500);
    const start = performance.now();
    const answers = await Promise.all(
      ['preview', 'edit', 'save'].map((action) =>
        request(app.port(), {
          ...{ method: 'POST', path: path(party).replace('preview', action) },
          ...{ headers: headersOf(party.cookie), body: formOf(200 * KB) }
        })
      )
    );
    expect(performance.now() - start).toBeGreaterThan(14_000);
    for (const { status, body } of answers) {
      expect(status).toBe(503);
      expect(visibleText(body)).toContain('Nothing was saved. Go back and send your text again');
    }
    end(hanging);
    expect((await send(party, 200 * KB, party.cookie)).status).toBe(200);
    expect(app.output()).not.toContain('Unexpected error');
  });

  test('gets the usual page after an error of the database, and keeps no place', async () => {
    const party = await app.invite();
    await app.query('alter table host_link rename to host_link_away');
    try {
      const answers = await Promise.all(
        Array.from({ length: 2 * PLACES }, () => send(party, 200 * KB, party.cookie))
      );
      for (const { status, body, headers } of answers) {
        expect(status).toBe(500);
        expect(body).toContain('<html lang="en-GB">');
        expect(headers['cache-control']).toBe('no-store');
      }
    } finally {
      await app.query('alter table host_link_away rename to host_link');
    }
    expect((await send(party, 200 * KB, party.cookie)).status).toBe(200);
  });
});
