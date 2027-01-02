import { randomUUID } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { CREATE_COOKIE } from '#lib/server/create-access.ts';
import { hashToken, newToken } from '#lib/server/token.ts';
import { cookiesFor, copiesOf, startIn } from '../copies.ts';
import { expectedOf } from '../expected.ts';
import { request } from '../http.ts';
import { inDays, ORIGIN, useParty } from '../party.ts';

// Only the host of an event makes a new one out of it, and both stay apart from then on. These are
// requests that no page of the app would send. An assertion that fails prints its values. So none of
// them contains a token or a code.

const LIST = 'Hidden Ada + Hidden Ben\nHidden Cem';
const main = (body: string) => body.slice(body.indexOf('<main'), body.indexOf('</main>'));

describe('copying an event', () => {
  const app = useParty(19);
  const copies = copiesOf(app);
  const expected = expectedOf(app);

  test('does not exist for guests, other hosts and strangers', async () => {
    const party = await expected.inviteWith(LIST, { title: 'Hidden party' });
    const guest = await app.respond(party.address);
    const other = await app.invite();
    const before = await copies.count();
    const nothing = main((await app.get('/e/aaaaaaaaaaaaaaaa/host/copy')).body);
    expect(nothing).toContain('Page not found');
    for (const cookie of [
      ...['', 'host_token=x', other.cookie, guest.cookie],
      ...[`host_token=${guest.token}`, `response_token=${party.token}`]
    ]) {
      for (const answer of [
        await app.get(copies.page(party), cookie),
        await copies.send(party, { guests: 'yes' }, { cookie }),
        // Nor does a wrong form say more.
        await copies.send(party, startIn(-1), { cookie }),
        await copies.send(party, {}, { cookie, token: 'x' })
      ]) {
        expect(answer.status).toBe(404);
        expect(main(answer.body) === nothing).toBe(true);
        expect(answer.headers['set-cookie']).toBeUndefined();
      }
    }
    expect(await copies.count()).toBe(before);
  });

  test.each([
    ['revoked', 'update host_link set revoked_at = now() where event_id = $1'],
    ['of an event that is due', 'update event set delete_after = now() where id = $1'],
    ['of a deleted event', 'delete from event where id = $1']
  ])('ends with the link of the host: %s', async (_, query) => {
    const party = await expected.inviteWith(LIST);
    await app.query(query, [party.id]);
    const token = newToken();
    expect((await app.get(copies.page(party), party.cookie)).status).toBe(404);
    expect((await copies.send(party, {}, { token })).status).toBe(404);
    expect(await copies.find(token)).toBeUndefined();
  });

  test('needs a form of the app', async () => {
    const party = await app.invite();
    const before = await copies.count();
    const body = new URLSearchParams({ token: newToken(), ...startIn(30) }).toString();
    for (const method of ['GET', 'HEAD', 'DELETE', 'PUT', 'PATCH']) {
      const headers = { cookie: party.cookie, origin: ORIGIN };
      await request(app.port(), { method, path: `${copies.page(party)}?${body}`, headers });
    }
    for (const origin of ['https://other.example', 'null']) {
      const { status } = await app.postBody(copies.page(party), body, party.cookie, origin);
      expect(status).toBe(403);
    }
    expect(await copies.count()).toBe(before);
  });

  test.each<[string, Record<string, string>]>([
    ['no start', { start_date: '', start_time: '' }],
    ['no day', { start_date: '' }],
    ['no time', { start_time: '' }],
    ['a start in the past', startIn(-1)],
    ['a start in more than two years', startIn(2 * 366 + 1)],
    ['a day that does not exist', { start_date: '2099-02-30' }],
    ['a time that the clocks leave out', { start_date: 'SPRING', start_time: '02:30' }],
    ['something else', { start_date: '\0<b>', start_time: "' or 1=1" }]
  ])('accepts no impossible start: %s', async (_, fields) => {
    const party = await app.invite();
    const token = newToken();
    // The last Sunday in March of the next year, when Zurich moves its clocks.
    const march = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 2, 31));
    march.setUTCDate(31 - march.getUTCDay());
    const sent = Object.entries({ ...startIn(30), ...fields }).map(([name, value]) => [
      name,
      value.replace('SPRING', march.toISOString().slice(0, 10))
    ]);
    const answer = await copies.send(party, Object.fromEntries(sent) as typeof fields, { token });
    expect(answer.status).toBe(400);
    expect(answer.body).toContain('aria-invalid="true"');
    expect(answer.body).not.toContain('<b>');
    expect(await copies.find(token)).toBeUndefined();
  });

  test('accepts no token that the app has not made', async () => {
    const party = await app.invite();
    const before = await copies.count();
    for (const token of ['', 'x', 'a'.repeat(42), `${'a'.repeat(43)}/`]) {
      expect((await copies.send(party, {}, { token })).status).toBe(400);
    }
    expect(await copies.count()).toBe(before);
  });

  test('a token of another event leads where its link leads, and changes nothing', async () => {
    const party = await app.invite();
    const other = await app.invite({ title: 'Another' });
    const before = await copies.count();
    const read = () => app.query('select row_to_json(event) from event order by id');
    const events = await read();
    const answer = await copies.send(party, {}, { token: other.token });
    expect(answer.headers.location).toBe(`${other.address}/host`);
    // The own one, too.
    const own = await copies.send(party, {}, { token: party.token });
    expect(own.headers.location).toBe(`${party.address}/host`);

    // One that no longer opens anything does not open anything here either.
    await app.query('update host_link set revoked_at = now() where token_hash = $1', [
      hashToken(other.token)
    ]);
    const revoked = await copies.send(party, {}, { token: other.token });
    expect(revoked.status).toBe(404);
    expect(revoked.headers['set-cookie']).toBeUndefined();
    expect(await copies.count()).toBe(before);
    expect(await read()).toEqual(events);
  });

  test('gives the new event a link of its own, and no old one opens it', async () => {
    const party = await app.invite();
    const second = newToken();
    await app.query('insert into host_link (event_id, token_hash) values ($1, $2)', [
      party.id,
      hashToken(second)
    ]);
    const guest = await app.respond(party.address);
    const { created } = await copies.copy(party);
    expect((await app.get(`/h/${created.token}`)).headers.location).toBe(`${created.address}/host`);
    for (const token of [party.token, second]) {
      expect((await app.get(`/h/${token}`)).headers.location).toBe(`${party.address}/host`);
    }
    expect((await app.get(`/r/${guest.token}`)).headers.location).toBe(`${party.address}/reply`);

    // Also once guests can see it.
    for (const status of ['draft', 'published'] as const) {
      await app.set(created, { status });
      for (const cookie of [party.cookie, `host_token=${second}`, guest.cookie]) {
        for (const page of ['/host', '/host/edit', '/host/preview', '/host/expected', '/reply']) {
          expect((await app.get(created.address + page, cookie)).status).toBe(404);
        }
      }
      expect((await app.get(`${party.address}/host`, created.cookie)).status).toBe(404);
    }
  });

  test('tells the next page nothing but what to check, only there and only once', async () => {
    const party = await app.invite({
      ...{ title: 'Hidden title', silenceMeans: 'no' },
      rsvpDate: inDays(10).toISOString().slice(0, 10)
    });
    const another = await app.invite({ status: 'draft' });
    const { answer, created } = await copies.copy(party);
    const lines = answer.headers['set-cookie'] ?? [];
    const [line = ''] = lines.filter((it) => it.startsWith('host_done='));
    expect(line.split('; ').toSorted()).toEqual(
      [
        ...['HttpOnly', 'Max-Age=60', 'SameSite=Lax', 'Secure', 'host_done=copied.silence'],
        `Path=${created.address}/host/edit`
      ].toSorted()
    );
    expect(answer.headers.location).toBe(`${created.address}/host/edit`);
    expect(cookiesFor(answer, `${another.address}/host/edit`)).toBe('');

    // Whatever the cookie contains, the page shows only its own texts.
    for (const value of ['', 'added', 'x.silence', '<b>', 'copied.<b>']) {
      const cookie = `${created.cookie}; host_done=${encodeURIComponent(value)}`;
      const { status, body } = await app.get(`${created.address}/host/edit`, cookie);
      expect(status).toBe(200);
      expect(body).not.toContain('<b>');
      expect(body).not.toContain('did not respond counted');
    }
  });

  test('shows a title only as text, and writes nothing into the log', async () => {
    const title = 'Hidden <img src=x onerror=alert(1)>';
    const party = await expected.inviteWith(LIST, { title });
    const { body } = await app.get(copies.page(party), party.cookie);
    expect(body).toContain('Hidden &lt;img');
    expect(body).not.toContain('<img src=x');
    const { created } = await copies.copy(party, { guests: 'yes' });
    for (const secret of ['Hidden', party.token, created.token, created.publicId]) {
      expect(app.output().includes(secret)).toBe(false);
    }
  });
});

describe('with an access code', () => {
  /** Both only exist in this test. */
  const CODE = 'an invented code';
  const WRONG = 'mistyped & "code"';
  const app = useParty(19, () => ({ CREATE_CODE: CODE }));
  const copies = copiesOf(app);
  const expected = expectedOf(app);
  const proofOf = (answer: { headers: { 'set-cookie'?: string[] } }) =>
    cookiesFor(answer, '/')
      .split('; ')
      .find((cookie) => cookie.startsWith(CREATE_COOKIE)) ?? '';

  test('nothing is created without access, and the page keeps what was entered', async () => {
    const party = await expected.inviteWith(LIST);
    const before = await copies.count();
    const page = await app.get(copies.page(party), party.cookie);
    expect(page.body).toContain('name="code"');
    expect(page.body).toContain('name="start_date"');

    const token = newToken();
    const fields = { ...startIn(300), start_time: '19:15', guests: 'yes' };
    for (const [code, message] of [
      [undefined, 'needs the access code'],
      ['', 'needs the access code'],
      [WRONG, 'This is not the access code']
    ] as const) {
      const answer = await copies.send(
        party,
        { ...fields, ...(code !== undefined && { code }) },
        { token }
      );
      expect(answer.status).toBe(400);
      expect(answer.body).toContain(message);
      expect(answer.body).toMatch(new RegExp(`name="start_date"[^>]*value="${fields.start_date}"`));
      expect(answer.body).toMatch(/name="start_time"[^>]*value="19:15"/);
      expect(answer.body).toMatch(/<input[^>]*name="guests"[^>]*checked/);
      expect(answer.body).not.toContain('mistyped');
      expect(answer.body.includes(token)).toBe(true);
      expect(answer.body.match(/ autofocus/g)).toHaveLength(1);
      expect(answer.headers['set-cookie']).toBeUndefined();
    }
    // The code belongs into the body, and the cookie has to be a valid proof.
    const inAddress = `${copies.page(party)}?code=${encodeURIComponent(CODE)}`;
    expect((await app.post(inAddress, { token, ...fields }, party.cookie)).status).toBe(400);
    const forged = `${party.cookie}; ${CREATE_COOKIE}=9999999999.${'a'.repeat(43)}`;
    expect((await copies.send(party, fields, { token, cookie: forged })).status).toBe(400);
    expect(await copies.count()).toBe(before);

    // With a wrong start, the code still counts, and nobody enters it twice.
    const late = await copies.send(party, { ...startIn(-1), code: CODE }, { token });
    expect(late.status).toBe(400);
    expect(proofOf(late)).not.toBe('');
    expect(late.body).not.toContain('name="code"');
    expect(await copies.count()).toBe(before);

    const created = await copies.send(party, { ...fields, code: CODE }, { token });
    expect(created.status).toBe(303);
    expect(await copies.count()).toBe(before! + 1);
    // The same form needs no code to lead there.
    const again = await copies.send(party, fields, { token });
    expect(again.headers.location).toBe(created.headers.location);
    const cookie = `${party.cookie}; ${proofOf(created)}`;
    expect((await app.get(copies.page(party), cookie)).body).not.toContain('name="code"');
    expect((await copies.send(party, {}, { cookie })).status).toBe(303);
    expect(app.output()).not.toContain('mistyped');
  });

  test('a foreigner learns nothing from the field, and wastes no attempt', async () => {
    const party = await app.invite();
    for (let time = 0; time < 25; time++) {
      const { status } = await copies.send(party, { code: WRONG }, { cookie: '' });
      expect(status).toBe(404);
    }
    expect((await app.post(`/new?form=${randomUUID()}`, { code: CODE })).status).toBe(303);
  });

  // The last one, because nobody can enter the code after it.
  test('counts failures together with those on the page for new events', async () => {
    const party = await expected.inviteWith(LIST);
    const before = await copies.count();
    const statuses: (number | undefined)[] = [];
    for (let time = 0; time < 22; time++) {
      const answer = await (time % 2
        ? app.post('/new', { code: WRONG })
        : copies.send(party, { code: WRONG }));
      statuses.push(answer.status);
    }
    expect(statuses.slice(-2)).toEqual([429, 429]);
    const locked = await copies.send(party, { guests: 'yes', code: CODE });
    expect(locked.status).toBe(429);
    expect(locked.body).toMatch(/Try again in 1\d minutes/);
    expect(locked.body).toMatch(/<input[^>]*name="guests"[^>]*checked/);
    expect(await copies.count()).toBe(before);
  });
});
