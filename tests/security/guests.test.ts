import { randomUUID } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { drizzle } from 'drizzle-orm/node-postgres';
import { describe, expect, test } from 'vitest';
import { answerField } from '#lib/question.ts';
import { correctGuest } from '#lib/server/db/guests.ts';
import { stateOf } from '#lib/server/response-state.ts';
import { request } from '../http.ts';
import { answersTo, ORIGIN, useParty, type Party } from '../party.ts';

// The rights of a host over responses, for requests that no page of the app would send.

const app = useParty(19);
const TOO_MUCH = 'x'.repeat(20_000);
const QUESTIONS = [{ label: 'How do you travel?' }];

const countOf = async ({ id }: Party) =>
  (await app.query('select 1 from response where event_id = $1', [id])).length;

/** Sends fields in this order, also several with the same name. */
const sendPairs = (path: string, pairs: string[][], cookie: string) =>
  request(app.port(), {
    ...{ method: 'POST', path, body: new URLSearchParams(pairs).toString() },
    headers: {
      ...{ 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN },
      ...{ accept: 'text/html', 'accept-language': 'en', cookie }
    }
  });

describe('list, export and every form', () => {
  test('do not exist for guests, other hosts and strangers', async () => {
    const [party, other] = [await app.invite({}, QUESTIONS), await app.invite({}, QUESTIONS)];
    const guest = await app.respond(party.address, { name: 'Hidden guest' });
    const before = await app.read(guest);
    const [question] = party.questions;
    const pages = [
      ...['', '?status=yes', '?page=2', '/new', '/answers', '/export'],
      ...[`/answers?question=${question?.id}`, `/change?id=${guest.id}`, `/remove?id=${guest.id}`],
      ...[`/change?id=${randomUUID()}`, `/remove?id=${randomUUID()}`, '/change', '/remove']
    ];
    const forms = pages.filter((page) => /^\/(new|change|remove)/.test(page));
    const fields = { key: randomUUID(), name: 'Foreign', status: 'no', age: 'adult' };
    const [own, unknown] = [party.address, '/e/aaaaaaaaaaaaaaaa'];
    const main = (body: string) => body.slice(body.indexOf('<main'), body.indexOf('</main>'));
    const nothing = main((await app.get(`${unknown}/host/guests`)).body);
    expect(nothing).toContain('Page not found');
    // A file has no page of its own.
    const noFile = (await app.get(`${unknown}/host/guests/export`)).body;
    for (const cookie of [
      ...['', 'host_token=', 'host_token=x', other.cookie, guest.cookie],
      ...[`host_token=${guest.token}`, `response_token=${party.token}`]
    ]) {
      const session = `${cookie}; response_token=${guest.token}`;
      for (const [index, address] of [own, unknown].entries()) {
        for (const page of pages) {
          const answer = await app.get(`${address}/host/guests${page}`, session);
          expect({ index, page, status: answer.status }).toEqual({ index, page, status: 404 });
          expect(answer.headers['content-disposition']).toBeUndefined();
          expect(answer.body.includes('Hidden')).toBe(false);
          // The same page as for an event that has never existed.
          if (page === '/export') expect(answer.body).toBe(noFile);
          else expect(main(answer.body)).toBe(nothing);
        }
        for (const page of forms) {
          const answer = await app.post(`${address}/host/guests${page}`, fields, session);
          expect({ index, page, status: answer.status }).toEqual({ index, page, status: 404 });
          expect(main(answer.body)).toBe(nothing);
        }
      }
    }
    expect(await app.read(guest)).toEqual(before);
    expect(await countOf(party)).toBe(1);
  });

  test('never reach a response of another event', async () => {
    const [party, other] = [await app.invite({}, QUESTIONS), await app.invite({}, QUESTIONS)];
    const guest = await app.respond(other.address, { name: 'Hidden guest' });
    const before = await app.read(guest);
    for (const page of ['change', 'remove']) {
      const { headers, body } = await app.get(
        `${party.address}/host/guests/${page}?id=${guest.id}`,
        party.cookie
      );
      // The same answer as for one that has never existed.
      expect(headers.location).toBe(`${party.address}/host/guests`);
      expect(headers['set-cookie']?.join()).toContain('host_done=gone');
      expect(body.includes('Hidden')).toBe(false);
    }
    expect((await app.correct(party, guest, { status: 'no' })).status).toBe(303);
    expect((await app.takeOut(party, guest)).status).toBe(303);
    // Neither without the page, which looks for the response first.
    const client = await app.connect();
    try {
      const correction = {
        ...{ status: 'no' as const, companionAdults: 0, companionChildren: 0 },
        ...{ adultNames: [], childNames: [] }
      };
      const state = before ? stateOf(before) : '';
      expect(await correctGuest(drizzle({ client }), party, guest.id, state, correction, '')).toBe(
        'gone'
      );
    } finally {
      client.release();
    }
    expect(await app.read(guest)).toEqual(before);
    const [foreign] = other.questions;
    const answers = await app.get(
      `${party.address}/host/guests/answers?question=${foreign?.id}`,
      party.cookie
    );
    expect(answers.headers.location).toBe(`${party.address}/host/guests/answers`);
  });

  test('accept no other ID, key or number than the app writes', async () => {
    const party = await app.invite({}, QUESTIONS);
    const guest = await app.respond(party.address);
    const wrong = ['', 'x', "' or 1=1", `${guest.id}x`, guest.id.toUpperCase(), '\0', TOO_MUCH];
    for (const [index, value] of wrong.entries()) {
      const id = encodeURIComponent(value);
      for (const page of ['change', 'remove']) {
        const path = `${party.address}/host/guests/${page}?id=${id}`;
        if (value !== TOO_MUCH) {
          expect({ index, status: (await app.get(path, party.cookie)).status }).toEqual({
            ...{ index, status: 404 }
          });
          expect((await app.post(path, { status: 'no' }, party.cookie)).status).toBe(404);
        }
      }
      expect((await app.enter(party, {}, { key: value })).status).toBe(400);
      if (value === TOO_MUCH) continue;
      for (const query of [`status=${id}`, `page=${id}`]) {
        const list = await app.get(`${party.address}/host/guests?${query}`, party.cookie);
        expect(list.status).toBe(200);
      }
    }
    expect(await countOf(party)).toBe(1);
  });

  test('change nothing without a form of the app', async () => {
    const party = await app.invite();
    const guest = await app.respond(party.address);
    const before = await app.read(guest);
    const paths = [
      `/new?key=${randomUUID()}&name=Foreign&status=yes&age=adult`,
      `/change?id=${guest.id}&status=no`,
      `/remove?id=${guest.id}`,
      '/export'
    ].map((path) => `${party.address}/host/guests${path}`);
    for (const path of paths) {
      for (const method of ['GET', 'HEAD', 'DELETE', 'PUT', 'PATCH']) {
        const headers = { cookie: party.cookie, origin: ORIGIN };
        await request(app.port(), { method, path, headers });
      }
      for (const origin of ['https://other.example', 'null']) {
        const fields = { key: randomUUID(), name: 'Foreign', status: 'no', age: 'adult' };
        expect((await app.post(path, fields, party.cookie, origin)).status).toBe(403);
      }
    }
    expect(await app.read(guest)).toEqual(before);
    expect(await countOf(party)).toBe(1);
  });
});

describe('what a host sends', () => {
  test('never changes name, note, age or answers of a guest', async () => {
    const party = await app.invite({}, QUESTIONS);
    const [question] = party.questions;
    const guest = await app.respond(party.address, {
      ...{ note: 'My note', ...answersTo(party.questions, 'By train') }
    });
    const before = await app.read(guest);
    const others = {
      ...{ name: 'Other', note: 'Other', age: 'child', guest_name: 'Other', token: 'x' },
      ...{ [answerField(question?.id ?? '')]: 'Other', [answerField(randomUUID())]: 'Other' },
      ...{ added_by_host: 'true', guest_status_at: '2020-01-01', edit_token_hash: '' }
    };
    expect((await app.correct(party, guest, others)).status).toBe(303);
    expect(await app.read(guest)).toEqual(before);
    const answer = await app.correct(party, guest, { ...others, status: 'maybe' });
    expect(answer.status).toBe(303);
    expect(await app.read(guest)).toEqual({ ...before, status: 'maybe' });

    // An entry has no note and no answers either.
    const [entered] = [await app.enter(party, { ...others, name: 'Rosa' })];
    expect(entered?.status).toBe(303);
    const rows = await app.query(
      `select guest_name, note, edit_token_hash is null as no_link,
         (select count(*)::int from answer where answer.response_id = response.id) as answers
       from response where event_id = $1 and added_by_host`,
      [party.id]
    );
    expect(rows).toEqual([{ guest_name: 'Rosa', note: null, no_link: true, answers: 0 }]);
  });

  test('has the same limits as everything else, also in repeated fields', async () => {
    const party = await app.invite();
    const guest = await app.respond(party.address);
    const now = await app.read(guest);
    const state = now ? stateOf(now) : '';
    const wrong: Record<string, string>[] = [
      { companion_adults: '11' },
      { companion_adults: '6', companion_children: '5' },
      { companion_adults: '-1' },
      { companion_adults: '1e1' },
      { companion_children: TOO_MUCH },
      { companion_adults: '1', adult_names: 'Bob\nCem' },
      { companion_adults: '1', adult_names: 'x'.repeat(81) },
      { companion_adults: '1', adult_names: TOO_MUCH },
      { status: '' },
      { status: TOO_MUCH }
    ];
    for (const [index, fields] of wrong.entries()) {
      const answers = [await app.enter(party, fields), await app.correct(party, guest, fields)];
      for (const { status, body } of answers) {
        expect({ index, status }).toEqual({ index, status: 400 });
        expect(body.length).toBeLessThan(60_000);
      }
    }
    expect((await app.enter(party, { name: TOO_MUCH })).status).toBe(400);
    expect(await app.read(guest)).toEqual(now);

    // Only the first one counts.
    const pairs = [
      ...[
        ['status', 'yes'],
        ['status', 'no'],
        ['companion_adults', '1'],
        ['companion_adults', '99']
      ],
      ...[
        ['age', 'adult'],
        ['age', 'child']
      ]
    ];
    const [key, second] = [randomUUID(), randomUUID()];
    const { date_state = '' } = await app.statesOf(party.address);
    const date = [
      ['date_state', date_state],
      ['date_state', 'x']
    ];
    const base = `${party.address}/host/guests`;
    const added = await sendPairs(
      `${base}/new`,
      [...date, ['key', key], ['key', second], ['name', 'Rosa'], ['name', 'Other'], ...pairs],
      party.cookie
    );
    expect(added.status).toBe(303);
    const changed = await sendPairs(
      `${base}/change?id=${guest.id}&id=${randomUUID()}`,
      [...date, ['state', state], ['state', 'x'], ...pairs],
      party.cookie
    );
    expect(changed.status).toBe(303);
    expect(await app.read(guest)).toEqual({ ...now, companionAdults: 1 });
    expect(
      await app.query('select guest_name, entry_key from response where added_by_host')
    ).toContainEqual({ guest_name: 'Rosa', entry_key: key });
    expect(await countOf(party)).toBe(2);
  });

  test('stays out of addresses and of the log', async () => {
    const party = await app.invite();
    const name = 'Hidden Rosa';
    const hidden = { name, companion_adults: '1', adult_names: 'Hidden Bob' };
    const key = randomUUID();
    const answers = [
      await app.enter(party, hidden, { key }),
      await app.enter(party, { ...hidden, status: 'no' }, { key }),
      await app.enter(party, { ...hidden, companion_adults: 'x' })
    ];
    const [entry] = await app.query<{ id: string }>('select id from response where event_id = $1', [
      party.id
    ]);
    const id = entry?.id ?? '';
    answers.push(await app.correct(party, { id }, { status: 'maybe' }, { state: 'x' }));
    answers.push(await app.correct(party, { id }, { status: 'maybe' }));
    answers.push(await app.takeOut(party, { id }));
    expect(answers.map(({ status }) => status)).toEqual([303, 409, 400, 409, 303, 303]);
    for (const { headers } of answers) {
      expect(JSON.stringify(headers).includes('Hidden')).toBe(false);
    }
    expect(app.output().includes('Hidden')).toBe(false);
    expect(app.output().includes(party.token)).toBe(false);
  });
});

describe('the export', () => {
  const FORMULA = '=HYPERLINK("https://other.example";"x")';
  const read = (body: string, delimiter: string) =>
    parse(body, { bom: true, delimiter, record_delimiter: '\r\n' });

  test.each([
    ['en-GB', ',', ';', 'guest-list.csv'],
    ['de-CH', ';', ',', 'gaesteliste.csv']
  ])('is plain text in %s, whatever guests and questions contain', async (...row) => {
    const [language, separator, , name] = row;
    const party = await app.invite({ title: 'Hidden title' }, [
      { label: FORMULA },
      { label: '@SUM(1)', type: 'choice', options: ['-2+3', '=1'] }
    ]);
    const texts = {
      ...{ name: FORMULA, note: ' \u202E=1+1\nSie sagt "ja"; Zoë, 🎉', companion_adults: '2' },
      ...{
        companion_children: '1',
        adult_names: '+41 79 123\n"Bob"; =SUM(1)',
        child_names: '@Lea'
      },
      ...answersTo(party.questions, 'x\n=cmd|1!A', '-2+3')
    };
    expect((await app.respond(party.address, texts)).status).toBe(303);
    const { status, headers, body, bytes } = await app.get(
      `${party.address}/host/guests/export`,
      party.cookie,
      language
    );
    expect(status).toBe(200);
    expect(headers).toMatchObject({
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${name}"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    });
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(body.includes('Hidden title')).toBe(false);
    expect(body.includes(party.token) || body.includes(party.publicId)).toBe(false);

    const [heading, guest, ...companions] = read(body, separator);
    expect(heading?.slice(-2)).toEqual([`'${FORMULA}`, "'@SUM(1)"]);
    expect(guest).toHaveLength(heading?.length ?? 0);
    expect(guest?.[1]).toBe(`'${FORMULA}`);
    expect(guest?.slice(-2)).toEqual(["x\n'=cmd|1!A", "'-2+3"]);
    // Direction marks may be left out before a text is stored, but the text stays one.
    expect(guest?.at(-3)).toMatch(/^'.*=1\+1\nSie sagt "ja"; Zoë, 🎉$/su);
    expect(companions.map((cells) => cells[1])).toEqual([
      `"Bob";' =SUM(1)`,
      "'+41 79 123",
      "'@Lea"
    ]);
    expect(companions.map((cells) => cells[2])).toEqual(Array(3).fill(`'${FORMULA}`));

    // No cell begins like a formula, with either separator.
    for (const delimiter of [';', ',']) {
      const cells = parse(body, {
        bom: true,
        delimiter,
        relax_quotes: true,
        relax_column_count: true
      });
      for (const cell of cells.flat()) expect(cell).not.toMatch(/^[\s\p{Cf}]*[=+@-]/u);
    }
  });

  test('of an event without responses contains only the headings', async () => {
    const party = await app.invite({}, QUESTIONS);
    const { body } = await app.get(`${party.address}/host/guests/export`, party.cookie);
    const rows = read(body, ',');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.at(-1)).toBe('How do you travel?');
  });
});
