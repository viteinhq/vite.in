import { randomUUID } from 'node:crypto';
import { expect, describe, test } from 'vitest';
import { request } from '../http.ts';
import { missingOf } from '../missing.ts';
import { inDays, ORIGIN, useParty, type Party } from '../party.ts';
import { visibleText } from '../text.ts';

// Who is missing, and whom the host has reminded, is a matter of the host alone. These are requests
// that no page of the app would send, and the texts that leave the app.

const app = useParty(19);
const it = missingOf(app);
const { assignments, expected } = it;
const LIST = 'Hidden Ada Muster + Hidden Ben Muster\nHidden Cem Beispiel\nHidden Dora Beispiel';
const main = (body: string) => body.slice(body.indexOf('<main'), body.indexOf('</main>'));
const NOBODY = { 'Hidden Ada Muster': null, 'Hidden Cem Beispiel': null };

/** An event in which somebody is missing for every reason. */
async function gather(values: Parameters<typeof app.invite>[0] = {}) {
  const party = await expected.inviteWith(LIST, values);
  const cem = await app.respond(party.address, { name: 'Hidden Cem Beispiel', status: 'maybe' });
  await assignments.assign(party, cem, 'Hidden Cem Beispiel');
  const dora = await app.respond(party.address, { name: 'Hidden Dora Beispiel' });
  await assignments.assign(party, dora, 'Hidden Dora Beispiel');
  const uncle = await app.respond(party.address, {
    ...{ name: 'Hidden Uncle', status: 'maybe', companion_adults: '1' },
    adult_names: 'Hidden Companion'
  });
  // Dora has not seen the new date. The others have agreed to it since.
  await app.query('update event set rescheduled_at = clock_timestamp() where id = $1', [party.id]);
  for (const guest of [cem, uncle]) expect((await app.confirm(guest)).status).toBe(303);
  return { party, guests: [cem, dora, uncle] };
}

describe('the page about missing guests and its form', () => {
  test('do not exist for guests, other hosts and strangers', async () => {
    const { party, guests } = await gather();
    const other = await expected.inviteWith('Somebody Else');
    const ids = [await it.idOf(party, 'Hidden Ada Muster')];
    const nothing = main((await app.get('/e/aaaaaaaaaaaaaaaa/host/missing')).body);
    expect(nothing).toContain('Page not found');
    for (const cookie of [
      ...['', 'host_token=x', other.cookie, guests[0]?.cookie ?? ''],
      ...[`host_token=${guests[0]?.token}`, `response_token=${party.token}`]
    ]) {
      for (const answer of [
        await app.get(it.base(party), cookie),
        await it.markAll(party, ids, { cookie })
      ]) {
        expect(answer.status).toBe(404);
        expect(main(answer.body) === nothing).toBe(true);
        expect(answer.body.includes('Hidden')).toBe(false);
      }
    }
    expect(await it.reminders(party)).toMatchObject(NOBODY);
  });

  test('only reach households of the own event', async () => {
    const { party } = await gather();
    const foreign = await expected.inviteWith('Foreign');
    const [own, other] = [
      await it.idOf(party, 'Hidden Ada Muster'),
      await it.idOf(foreign, 'Foreign')
    ];
    const answer = await it.markAll(party, [own, other]);
    // The same as for one that nobody knows.
    expect(answer.headers['set-cookie']?.join()).toContain('reminded_some');
    const unknown = await it.markAll(party, [own, randomUUID()]);
    expect(unknown.headers['set-cookie']?.join()).toContain('reminded_some');
    expect(await it.reminders(foreign)).toEqual({ Foreign: null });
    expect((await it.reminders(party))['Hidden Ada Muster']).toBeInstanceOf(Date);
  });

  test('accept nothing but IDs, and no more than a form has', async () => {
    const { party } = await gather();
    const id = await it.idOf(party, 'Hidden Ada Muster');
    for (const value of ['', 'x', "' or 1=1", '\0', `${id}x`, id.toUpperCase(), `${id},${id}`]) {
      const { status } = await it.markAll(party, [id, value]);
      expect({ value, status }).toEqual({ value, status: 400 });
    }
    expect((await it.markAll(party, Array<string>(101).fill(id))).status).toBe(413);
    expect(await it.reminders(party)).toMatchObject(NOBODY);
  });

  test('change nothing without a form of the app', async () => {
    const { party } = await gather();
    const body = `household=${await it.idOf(party, 'Hidden Ada Muster')}`;
    for (const method of ['GET', 'HEAD', 'DELETE', 'PUT', 'PATCH']) {
      const headers = { cookie: party.cookie, origin: ORIGIN };
      await request(app.port(), { method, path: `${it.base(party)}?${body}`, headers });
    }
    for (const origin of ['https://other.example', 'null']) {
      const { status } = await app.postBody(it.base(party), body, party.cookie, origin);
      expect(status).toBe(403);
    }
    // Opening the page, and with it all links to WhatsApp, marks nothing either.
    expect((await it.texts(party)).length).toBeGreaterThan(0);
    expect(await it.reminders(party)).toMatchObject(NOBODY);
  });

  test.each([
    ['revoked', 'update host_link set revoked_at = now() where event_id = $1'],
    ['of an event that is due', 'update event set delete_after = now() where id = $1'],
    ['of a deleted event', 'delete from event where id = $1']
  ])('end with the link of the host: %s', async (_, query) => {
    const { party } = await gather();
    const ids = [await it.idOf(party, 'Hidden Ada Muster')];
    await app.query(query, [party.id]);
    for (const answer of [await it.open(party), await it.markAll(party, ids)]) {
      expect(answer.status).toBe(404);
      expect(answer.body.includes('Hidden')).toBe(false);
    }
    const marked = await app.query(
      'select 1 from household where id = any($1) and reminded_at is not null',
      [ids]
    );
    expect(marked).toEqual([]);
  });

  test('tell guests nothing: their pages are the same before and after', async () => {
    const { party, guests } = await gather();
    const [cem] = guests;
    const look = async () => {
      const pages = [];
      for (const page of ['', '/reply', '/calendar.ics']) {
        const { status, body } = await app.get(party.address + page, cem?.cookie);
        pages.push({
          status,
          body: body.replaceAll(/[\w-]{43}|nonce-[^'"]+|nonce="[^"]+"/g, 'RANDOM')
        });
      }
      return pages;
    };
    const before = await look();
    expect((await it.mark(party, 'Hidden Cem Beispiel')).status).toBe(303);
    expect(JSON.stringify(await look()) === JSON.stringify(before)).toBe(true);
  });
});

describe('the texts for guests', () => {
  /** Every text on the page: as a link, in the field, and for the scripts. */
  const sources = async (party: Party) => {
    const { body } = await it.open(party);
    const shown = [...body.matchAll(/<p[^>]*class="message[^>]*>([^<]*)</g)];
    return [...(await it.texts(party)), ...shown.map(([, text = '']) => text)];
  };
  const SITUATIONS: [string, Parameters<typeof app.set>[1]][] = [
    ['without a deadline', {}],
    ['before the deadline', { rsvpDate: '2099-06-01', rsvpDeadline: inDays(5) }],
    ['after the deadline', { rsvpDate: '2020-06-01', rsvpDeadline: inDays(-1) }],
    [
      'after the deadline, when silence is a no',
      { rsvpDate: '2020-06-01', rsvpDeadline: inDays(-1), silenceMeans: 'no' }
    ],
    ['after a cancellation that was taken back', { reinstatedAt: inDays(1) }],
    ['while responses are closed', { responsesClosedAt: inDays(-1) }]
  ];

  test.each(SITUATIONS)('contain no name and no secret link: %s', async (_, values) => {
    for (const locale of ['de-CH', 'en-GB']) {
      const { party, guests } = await gather({ locale, title: 'Garden party' });
      await app.set(party, values);
      const texts = await sources(party);
      expect(texts.length).toBeGreaterThanOrEqual(4);
      for (const text of texts) {
        expect(text).toContain('Garden party');
        expect(text).not.toMatch(/Hidden|Muster|Beispiel|Uncle|Companion/);
        for (const { token } of [party, ...guests]) expect(text.includes(token)).toBe(false);
        expect(text).not.toMatch(/\/[hpr]\//);
      }
      for (const text of await it.texts(party)) {
        // The link of the invitation stands at the end, and there is no other one.
        expect(text.match(/https?:\S+/g)).toEqual([`${ORIGIN}${party.address}`]);
        expect(text.endsWith(party.address)).toBe(true);
      }
    }
  });

  test('leave out a title that contains the link of the host', async () => {
    const { party } = await gather();
    await app.set(party, { title: `Look: ${ORIGIN}/h/${party.token}` });
    const texts = await sources(party);
    expect(texts.length).toBeGreaterThanOrEqual(4);
    for (const text of texts) expect(text.includes(party.token)).toBe(false);
  });
});

describe('the names', () => {
  const CODE = '<script>alert(1)</script>"\'><img src=x onerror=alert(1)>';

  test('of the list and of responses are only text, whatever they contain', async () => {
    const party = await expected.inviteWith(`${CODE}\nBen ${CODE.slice(0, 40)}`);
    await app.respond(party.address, { name: CODE, status: 'maybe' });
    const { status, body, headers } = await request(app.port(), {
      path: it.base(party),
      headers: { cookie: party.cookie, 'accept-encoding': 'gzip, br' }
    });
    expect(status).toBe(200);
    expect(body).not.toMatch(/<script>alert|<img src=x/);
    expect(body).toContain('&lt;script>alert(1)');
    expect(headers['content-security-policy']).toContain("default-src 'none'");
    expect(headers['cache-control']).toBe('no-store');
    expect(headers['referrer-policy']).toBe('origin');
    expect(headers['content-encoding']).toBeUndefined();
  });

  test('stay out of addresses, cookies and the log', async () => {
    const { party } = await gather();
    const page = await it.open(party);
    const marked = await it.mark(party, 'Hidden Ada Muster');
    const answers = [
      page,
      marked,
      await it.markAll(party, []),
      await it.open(party, '?reminded=yes')
    ];
    expect(answers.map(({ status }) => status)).toEqual([200, 303, 400, 200]);
    for (const { headers } of answers) {
      expect(JSON.stringify(headers).includes('Hidden')).toBe(false);
    }
    for (const [, address = ''] of page.body.matchAll(/(?:href|action)="([^"]*)"/g)) {
      expect(/Hidden|Muster|Beispiel/.test(address)).toBe(false);
    }
    expect(app.output().includes('Hidden')).toBe(false);
    expect(app.output().includes(party.token)).toBe(false);
  });
});

test('an error of the database shows the usual page without any detail', async () => {
  const party = await app.invite();
  await app.query('alter table household rename to household_away');
  try {
    const { status, body } = await it.open(party);
    expect(status).toBe(500);
    expect(visibleText(body)).not.toMatch(/household|relation|select/i);
  } finally {
    await app.query('alter table household_away rename to household');
  }
});
