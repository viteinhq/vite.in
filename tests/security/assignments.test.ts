import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { assignmentsOf } from '../assignments.ts';
import { request } from '../http.ts';
import { inDays, ORIGIN, useParty, type Guest, type Party } from '../party.ts';
import { visibleText } from '../text.ts';

// To which household a response belongs is a matter of the host alone. These are requests that no
// page of the app would send.

const app = useParty(19);
const it = assignmentsOf(app);
const { expected } = it;
const LIST = 'Hidden Ada Muster + Hidden Ben Muster\nHidden Cem Beispiel';
const TOO_MUCH = 'x'.repeat(20_000);
const main = (body: string) => body.slice(body.indexOf('<main'), body.indexOf('</main>'));

/** Every page and every form, with what a form of the host would contain. */
async function everything(party: Party, guest: { id: string }) {
  const household = await it.valueFor(party, 'Hidden Ada Muster');
  const [id = ''] = household.split('.');
  return {
    fields: {
      ...{ household, seen: '', pairs: `${guest.id}.${id}`, key: randomUUID() },
      ...{ name: 'Foreign', status: 'yes', age: 'adult' }
    },
    pages: [
      ...[`/assign?id=${guest.id}`, `/assign?id=${randomUUID()}`, '/assign', '/certain'],
      ...[`/new?household=${id}`, '/new']
    ],
    forms: [
      ...['assign', 'nobody', 'undo'].map((name) => `/assign?/${name}&id=${guest.id}`),
      ...['/assign?/assign', '/certain', '/new']
    ]
  };
}

describe('suggestions and every form for them', () => {
  test('do not exist for guests, other hosts and strangers', async () => {
    const { party, guests } = await it.gather(LIST, 'Hidden Ada Muster');
    const [guest] = guests;
    if (!guest) throw new Error('The guest is missing');
    const other = await expected.inviteWith('Somebody Else');
    const unknown = '/e/aaaaaaaaaaaaaaaa';
    const nothing = main((await app.get(`${unknown}/host/guests`)).body);
    expect(nothing).toContain('Page not found');
    const { fields, pages, forms } = await everything(party, guest);
    for (const cookie of [
      ...['', 'host_token=x', other.cookie, guest.cookie],
      ...[`host_token=${guest.token}`, `response_token=${party.token}`]
    ]) {
      const session = `${cookie}; response_token=${guest.token}`;
      for (const [index, address] of [party.address, unknown].entries()) {
        for (const page of pages) {
          const { status, body } = await app.get(`${address}/host/guests${page}`, session);
          expect({ index, page, status }).toEqual({ index, page, status: 404 });
          expect(main(body)).toBe(nothing);
        }
        for (const form of forms) {
          const { status, body } = await app.post(`${address}/host/guests${form}`, fields, session);
          expect({ index, form, status }).toEqual({ index, form, status: 404 });
          expect(main(body)).toBe(nothing);
        }
      }
    }
    expect(await it.decision(guest)).toBe('');
    expect(await app.query('select 1 from response where event_id = $1', [party.id])).toHaveLength(
      1
    );
  });

  test('never connect two events, neither on the server nor in the database', async () => {
    const { party, guests } = await it.gather('Ada Muster', 'Ada Muster');
    const foreign = await it.gather(LIST, 'Hidden Ada Muster');
    const [guest, hidden] = [guests[0], foreign.guests[0]];
    if (!guest || !hidden) throw new Error('A guest is missing');
    const household = await it.valueFor(foreign.party, 'Hidden Ada Muster');
    const own = await it.valueFor(party, 'Ada Muster');
    const [foreignId = '', ownId = ''] = [household.split('.')[0], own.split('.')[0]];

    // Their household: the same answer as for one that has never existed.
    const answers = [
      await it.send(party, guest, 'assign', { household }),
      await it.send(party, guest, 'assign', { household: `${randomUUID()}.x` })
    ];
    expect(answers.map(({ status }) => status)).toEqual([409, 409]);
    expect(answers[0] && main(answers[0].body)).toBe(answers[1] && main(answers[1].body));
    // Their response: as if the guest had deleted it.
    for (const [action, fields] of [
      ['assign', { household: own }],
      ['nobody', {}],
      ['undo', {}]
    ] as const) {
      const { status, headers } = await it.send(party, hidden, action, fields);
      expect({ status, location: headers.location }).toEqual({
        status: 303,
        location: it.base(party)
      });
      expect(headers['set-cookie']?.join()).toContain('host_done=gone');
    }
    const page = await app.get(`${it.base(party)}/assign?id=${hidden.id}`, party.cookie);
    expect(page.headers.location).toBe(it.base(party));
    expect(page.body.includes('Hidden')).toBe(false);
    // All certain ones at once, with one half or both from there.
    for (const pair of [
      `${guest.id}.${foreignId}`,
      `${hidden.id}.${ownId}`,
      `${hidden.id}.${foreignId}`
    ]) {
      const { status, headers } = await it.confirm(party, pair);
      expect(status).toBe(303);
      expect(headers['set-cookie']?.join()).toContain('host_done=assigned_some');
    }
    // By hand, the form stays and nobody is entered.
    const form = await app.get(`${it.base(party)}/new?household=${foreignId}`, party.cookie);
    expect(form.status).toBe(200);
    expect(form.body.includes('Hidden')).toBe(false);
    const entered = await app.enter(party, { name: 'Rosa', household });
    expect(entered.status).toBe(409);
    expect(entered.body).toContain('Rosa');

    for (const one of [guest, hidden]) expect(await it.decision(one)).toBe('');
    for (const event of [party, foreign.party]) {
      const stored = await app.query('select 1 from response where event_id = $1', [event.id]);
      expect(stored).toHaveLength(1);
    }
    await expect(
      app.query('update response set household_id = $1 where id = $2', [foreignId, guest.id])
    ).rejects.toMatchObject({ code: '23503' });
    await expect(
      app.query(
        "insert into response (event_id, guest_name, status, household_id, edit_token_hash) values ($1, 'X', 'yes', $2, 'x')",
        [party.id, foreignId]
      )
    ).rejects.toMatchObject({ code: '23503' });
  });

  test('accept no other ID, household or pair than the app writes', async () => {
    const { party, guests } = await it.gather('Ada Muster', 'Ada Muster');
    const [guest] = guests;
    if (!guest) throw new Error('The guest is missing');
    const [id = '', state = ''] = (await it.valueFor(party, 'Ada Muster')).split('.');
    const wrong = ['', 'x', "' or 1=1", '\0', `${id}x`, id.toUpperCase(), 'none', `.${state}`];
    for (const value of [...wrong, TOO_MUCH]) {
      const { status } = await it.send(party, guest, 'assign', { household: value });
      expect({ value, status }).toEqual({ value, status: 400 });
      if (value === TOO_MUCH) continue;
      const address = `${it.base(party)}/assign`;
      const query = `id=${encodeURIComponent(value)}`;
      expect((await app.get(`${address}?${query}`, party.cookie)).status).toBe(404);
      const sent = await app.post(`${address}?/nobody&${query}`, { seen: '' }, party.cookie);
      expect(sent.status).toBe(404);
    }
    // A state, and what the form was opened for, are only compared.
    for (const value of ['', '\0', 'x', TOO_MUCH]) {
      const changed = await it.send(party, guest, 'assign', { household: `${id}.${value}` });
      expect(changed.status).toBe(409);
      if (value) expect((await it.nobody(party, guest, { seen: value })).status).toBe(409);
    }
    const pair = `${guest.id}.${id}`;
    const [a, b] = [randomUUID(), randomUUID()];
    for (const pairs of [
      ...['', 'x', '.', '_', id, `${pair}_`, `_${pair}`, `${pair}.${id}`, `${pair},${pair}`],
      ...[`${pair.toUpperCase()}`, `${pair}\0`, TOO_MUCH, Array(501).fill(`${a}.${b}`).join('_')]
    ]) {
      const { status } = await it.confirm(party, pairs);
      expect({ pairs: pairs.slice(0, 90), status }).toEqual({
        ...{ pairs: pairs.slice(0, 90), status: 400 }
      });
    }
    expect((await app.post(`${it.base(party)}/certain`, {}, party.cookie)).status).toBe(400);
    expect(await it.decision(guest)).toBe('');
  });

  test('change nothing without a form of the app', async () => {
    const { party, guests } = await it.gather(LIST, 'Hidden Ada Muster');
    const [guest] = guests;
    if (!guest) throw new Error('The guest is missing');
    const { fields, pages, forms } = await everything(party, guest);
    const query = new URLSearchParams(fields).toString();
    for (const page of [...pages, ...forms, '']) {
      const path = `${it.base(party)}${page}${page.includes('?') ? '&' : '?'}${query}`;
      for (const method of ['GET', 'HEAD', 'DELETE', 'PUT', 'PATCH']) {
        await request(app.port(), {
          ...{ method, path, headers: { cookie: party.cookie, origin: ORIGIN } }
        });
      }
    }
    for (const form of forms) {
      for (const origin of ['https://other.example', 'null']) {
        const { status } = await app.post(it.base(party) + form, fields, party.cookie, origin);
        expect({ form, status }).toEqual({ form, status: 403 });
      }
    }
    expect(await it.decision(guest)).toBe('');
    expect(await app.query('select 1 from response where event_id = $1', [party.id])).toHaveLength(
      1
    );
  });

  test.each([
    ['revoked', 'update host_link set revoked_at = now() where event_id = $1'],
    ['of an event that is due', 'update event set delete_after = now() where id = $1'],
    ['of a deleted event', 'delete from event where id = $1']
  ])('end with the link of the host: %s', async (_, query) => {
    const { party, guests } = await it.gather(LIST, 'Hidden Ada Muster');
    const [guest] = guests;
    if (!guest) throw new Error('The guest is missing');
    const { fields, pages, forms } = await everything(party, guest);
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
    expect((await it.decision(guest)) || '').toBe('');
  });

  test('of as many responses as an event can have fit into a usual form', async () => {
    const party = await expected.inviteWith('Ada Muster');
    const household = (await it.valueFor(party, 'Ada Muster')).split('.')[0] ?? '';
    await app.query(
      `insert into response (event_id, guest_name, status, edit_token_hash)
       select $1::uuid, 'Ada Muster', 'yes', $1::text || '-' || n from generate_series(1, 500) n`,
      [party.id]
    );
    const pairs = await it.certain(party);
    expect(pairs.split('_')).toHaveLength(500);
    expect(new URLSearchParams({ pairs }).toString().length).toBeLessThan(40 * 1024);
    expect((await it.confirm(party, pairs)).status).toBe(303);
    const stored = await app.query(
      'select 1 from response where event_id = $1 and household_id = $2',
      [party.id, household]
    );
    expect(stored).toHaveLength(500);
    // Nobody else may send more than before.
    for (const cookie of [party.cookie, '']) {
      const { status } = await it.confirm(party, 'x'.repeat(65 * 1024), cookie);
      expect(status).toBe(413);
    }
  });
});

describe('a guest with the open link', () => {
  test('gets the same pages and answers, whether the name is on the list or not', async () => {
    const name = 'Ada Muster';
    const startsAt = inDays(20);
    /** Everything that a guest gets to see, without what is random in every event. */
    const visit = async (list: string | undefined) => {
      const party = await app.invite({ startsAt });
      if (list) await expected.paste(party, list);
      const seen: unknown[] = [];
      let guest: Guest | undefined = undefined;
      const keep = ({ status, headers, body }: Guest['answer']) => {
        const plain = (text = '') =>
          text
            .replaceAll(party.publicId, 'EVENT')
            .replaceAll(guest?.id ?? 'ID', 'ID')
            .replaceAll(/[\w-]{43}|nonce-[^'"]+|nonce="[^"]+"|DTSTAMP:\w+/g, 'RANDOM');
        const names = Object.keys(headers).sort();
        seen.push({ status, names, location: plain(headers.location), body: plain(body) });
      };
      const look = async () => {
        for (const page of ['', '/reply', '/reply/__data.json', '/reply/delete', '/calendar.ics']) {
          keep(await app.get(party.address + page, guest?.cookie));
        }
      };
      await look();
      guest = await app.respond(party.address, { name });
      keep(guest.answer);
      await look();
      // Neither does it show what the host says about the response.
      if (list?.includes(name)) await it.assign(party, guest, name);
      else if (list) await it.nobody(party, guest);
      await look();
      // A form with a mistake in it, and one that is stored.
      keep(await app.change(guest, { name, status: 'x' }));
      keep(await app.change(guest, { name, note: 'Cake' }));
      await look();
      return seen;
    };
    const listed = await visit(`${name} + Ben Muster\nCem Beispiel`);
    expect(JSON.stringify(listed)).toContain(name);
    expect(listed).toEqual(await visit('Eva Fremde + Ben Muster\nCem Beispiel'));
    expect(listed).toEqual(await visit(undefined));
  });

  test('never makes the server read the list', async () => {
    const party = await expected.inviteWith('Ada Muster');
    const tables = ['household', 'invitee'];
    for (const table of tables) await app.query(`alter table ${table} rename to ${table}_away`);
    try {
      const guest = await app.respond(party.address, {
        ...{ name: 'Ada Muster', companion_adults: '1' }
      });
      expect(guest.status).toBe(303);
      for (const page of ['', '/reply', '/reply/delete', '/reply/confirm', '/calendar.ics']) {
        const { status } = await app.get(party.address + page, guest.cookie);
        expect({ page, isError: (status ?? 500) >= 400 }).toEqual({ page, isError: false });
      }
      expect((await app.change(guest, { name: 'Eva Muster' })).status).toBe(303);
      expect((await app.confirm(guest)).status).toBe(303);
      const path = `${party.address}/reply/delete`;
      const deleted = await app.post(path, { id: guest.id }, guest.cookie);
      expect(deleted.status).toBe(303);
      // The tables are really away: the page of the host needs them.
      expect((await app.get(it.base(party), party.cookie)).status).toBe(500);
    } finally {
      for (const table of tables) await app.query(`alter table ${table}_away rename to ${table}`);
    }
    expect((await app.get(it.base(party), party.cookie)).status).toBe(200);
  });

  test('only ever reaches code that knows no list and compares no names', () => {
    const root = path.resolve(import.meta.dirname, '../..');
    const routes = path.join(root, 'src/routes');
    const files = readdirSync(routes, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(ts|svelte)$/.test(file) && !file.endsWith('.test.ts'))
      .filter((file) => !file.split(path.sep).includes('host'))
      .map((file) => path.join(routes, file));
    expect(files.map((file) => path.relative(routes, file))).toEqual(
      expect.arrayContaining([
        'e/[public_id]/+page.server.ts',
        'e/[public_id]/reply/+page.server.ts'
      ])
    );
    const reached = new Set<string>();
    const visit = (file: string) => {
      if (reached.has(file)) return;
      reached.add(file);
      // Types vanish from the app.
      const text = readFileSync(file, 'utf8').replaceAll(/import type [^;]+;/g, '');
      for (const [, name = ''] of text.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)) {
        if (name.startsWith('#lib/paraglide')) continue;
        const to = name.startsWith('#lib/')
          ? path.join(root, 'src/lib', name.slice('#lib/'.length))
          : name.startsWith('.')
            ? path.resolve(path.dirname(file), name)
            : undefined;
        if (to && /\.(ts|svelte)$/.test(to)) visit(to);
      }
    };
    files.forEach(visit);
    const names = [...reached].map((file) => path.relative(root, file));
    expect(names).toContain('src/lib/server/db/responses.ts');
    for (const file of [
      'matching.ts',
      'missing.ts',
      'assignment-page.ts',
      'db/assignments.ts',
      'db/expected.ts'
    ]) {
      expect(names).not.toContain(`src/lib/server/${file}`);
    }
  });
});

describe('the names', () => {
  const CODE = '<script>alert(1)</script>"\'><img src=x onerror=alert(1)>';

  test('of the list and of responses are only text, whatever they contain', async () => {
    const { party, guests } = await it.gather(`${CODE} + Ben\nRosa`, CODE, 'Eva');
    const [same, eva] = guests;
    if (!same || !eva) throw new Error('A guest is missing');
    const [id = ''] = (await it.valueFor(party, CODE)).split('.');
    const pages = [
      await app.get(it.base(party), party.cookie),
      await app.get(`${it.base(party)}/certain`, party.cookie),
      await app.get(`${it.base(party)}/assign?id=${same.id}`, party.cookie),
      await app.get(`${it.base(party)}/assign?id=${eva.id}`, party.cookie),
      await app.get(`${it.base(party)}/new?household=${id}`, party.cookie)
    ];
    await it.assign(party, same, CODE);
    pages.push(
      await app.get(it.base(party), party.cookie),
      await it.nobody(party, same, { seen: '' })
    );
    expect(pages.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200, 200, 409]);
    for (const { body, headers } of pages) {
      expect(body).not.toMatch(/<script>alert|<img src=x/);
      expect(body).toContain('&lt;script>alert(1)');
      expect(headers['content-security-policy']).toContain("default-src 'none'");
      expect(headers['cache-control']).toBe('no-store');
      expect(headers['content-encoding']).toBeUndefined();
      expect(body.includes(party.token) || body.includes(same.token)).toBe(false);
    }
  });

  test('stay out of addresses, cookies and the log', async () => {
    const { party, guests } = await it.gather(LIST, 'Hidden Ada Muster', 'Hidden Cem Beispiel');
    const [ada, cem] = guests;
    if (!ada || !cem) throw new Error('A guest is missing');
    const household = await it.valueFor(party, 'Hidden Cem Beispiel');
    const [id = ''] = household.split('.');
    const answers = [
      await app.get(`${it.base(party)}/assign?id=${ada.id}`, party.cookie),
      await app.get(`${it.base(party)}/certain`, party.cookie),
      await app.get(`${it.base(party)}/new?household=${id}`, party.cookie),
      await it.assign(party, ada, 'Hidden Cem Beispiel'),
      await it.nobody(party, ada),
      await it.undo(party, ada),
      await it.send(party, ada, 'assign', { household: `${id}.x` }),
      await it.confirm(party),
      await app.enter(party, { name: 'Hidden Cem Beispiel', household }),
      await app.get(`${it.base(party)}/export`, party.cookie)
    ];
    expect(answers.map(({ status }) => status)).toEqual([
      ...[200, 200, 200, 303, 303, 303, 409, 303, 409, 200]
    ]);
    for (const { headers } of answers) {
      expect(JSON.stringify(headers).includes('Hidden')).toBe(false);
    }
    // Neither in an address that a page links to.
    for (const { body } of answers.slice(0, 3)) {
      for (const [, address = ''] of body.matchAll(/(?:href|action|formaction)="([^"]*)"/g)) {
        expect(/Hidden|Muster|Beispiel/.test(address)).toBe(false);
      }
    }
    expect(app.output().includes('Hidden')).toBe(false);
    expect(app.output().includes(party.token)).toBe(false);
  });

  test('of a household are never a formula in the file', async () => {
    const formulas = ['=SUM(A1)', '@SUM(A1)', '=HYPERLINK("https://other.example")'];
    const { party, guests } = await it.gather(formulas.join('\n'), ...formulas.map(() => 'Ada'));
    for (const [index, guest] of guests.entries()) {
      await it.assign(party, guest, formulas[index] ?? '');
    }
    const { body } = await app.get(`${it.base(party)}/export`, party.cookie);
    const rows = parse(body, { bom: true, record_delimiter: '\r\n' });
    const column = rows.slice(1).map((row) => row.at(-1));
    expect(column).toEqual(formulas.map((name) => `'${name}`));
  });
});

test('a place in the list leads nowhere but to the list', async () => {
  const { party, guests } = await it.gather('Ada Muster', 'Ada Muster');
  const [guest] = guests;
  if (!guest) throw new Error('The guest is missing');
  for (const place of [
    ...['&status=//other.example', '&page=//other.example', '&page=-1', '&page=1e9'],
    ...['&status=%0d%0aset-cookie:x', '&next=https://other.example']
  ]) {
    const { status, headers } = await it.nobody(party, guest, { place });
    expect(status).toBe(303);
    expect(headers.location).toMatch(new RegExp(`^${it.base(party)}(\\?page=\\d+)?$`));
    await it.undo(party, guest);
  }
});

describe('an error of the database', () => {
  beforeAll(() => app.query('alter table household rename to household_away'));
  afterAll(() => app.query('alter table household_away rename to household'));

  test('shows the usual page without any detail', async () => {
    const party = await app.invite();
    const guest = await app.respond(party.address, { name: 'Ada Muster' });
    for (const page of ['', `/assign?id=${guest.id}`, '/certain', '/new']) {
      const { status, body } = await app.get(it.base(party) + page, party.cookie);
      expect({ page, status }).toEqual({ page, status: 500 });
      expect(visibleText(body)).not.toMatch(/household|relation|select/i);
      expect(body.includes('Ada')).toBe(false);
    }
  });
});
