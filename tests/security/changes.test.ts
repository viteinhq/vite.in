import { randomUUID } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { formatEventDate, toLocal } from '#lib/event-time.ts';
import { newToken } from '#lib/server/token.ts';
import { DAY, inDays, useParty, type Party } from '../party.ts';
import { visibleText } from '../text.ts';

// Package 1.7: a new date, cancelling, and who may confirm. An assertion that fails prints its
// values. So none of them contains a token.

const app = useParty(19);
const START = new Date(inDays(20).setSeconds(0, 0));
const invite = (values: Parameters<typeof app.invite>[0] = {}) =>
  app.invite({ startsAt: START, ...values });
const cancel = (party: Party, message = '', cookie = party.cookie) =>
  app.post(`${party.address}/host/cancel?/cancel`, { message }, cookie);
const takeBack = (party: Party, cookie = party.cookie) =>
  app.post(`${party.address}/host/cancel?/reinstate`, {}, cookie);
/** Sends the whole form to edit an event. */
const save = async (party: Party, fields: Record<string, string>, cookie = party.cookie) => {
  const stored = await app.readEvent(party);
  const { date, time } = toLocal(stored.startsAt, stored.timezone);
  return app.post(
    `${party.address}/host/edit`,
    {
      ...{ of: 'published', title: stored.title, host_name: stored.hostName, locale: 'en-GB' },
      ...{ start_date: date, start_time: time, time_zone: stored.timezone, max_companions: '3' },
      ...{ location: stored.locationName ?? '', address: stored.address ?? '', allow_maybe: 'on' },
      ...{ ...(await app.statesOf(party.address)), ...fields }
    },
    cookie
  );
};
const NEXT = { start_date: toLocal(new Date(START.getTime() + DAY), 'Europe/Zurich').date };
const headOf = (body: string) => body.slice(0, body.indexOf('</head>'));
const chatOf = async (party: Party) =>
  Object.fromEntries(
    [
      ...headOf((await app.get(party.address)).body).matchAll(
        /<meta property="og:(title|description|image)" content="([^"]*)"/g
      )
    ].map(([, name = '', content = '']) => [name, content] as const)
  );

test('strangers can neither cancel, take back, confirm nor read any of it', async () => {
  const [party, other] = [await invite(), await invite()];
  const [guest, foreign] = [await app.respond(party.address), await app.respond(other.address)];
  expect((await save(party, NEXT)).status).toBe(303);
  expect((await save(other, NEXT)).status).toBe(303);
  const cookies = {
    none: '',
    unknown: `host_token=${newToken()}; response_token=${newToken()}`,
    invalid: 'host_token=x; response_token=%zz',
    'the host of another event': other.cookie,
    'a guest of this event': guest.cookie,
    'a guest of another event': foreign.cookie
  };
  const before = [await app.readEvent(party), await app.read(guest)];
  /** For each request what the answers were. */
  const bodies: Set<string>[] = [];
  /** Nothing in the answer differs but what is new in every one. */
  const plain = (body: string) =>
    body.replace(/nonce="[^"]*"/g, '').replace(/\/e\/[\w-]+|__sveltekit_\w+/g, '');
  for (const [who, cookie] of Object.entries(cookies)) {
    const answers = [
      await cancel(party, 'Hi', cookie),
      await cancel(party, 'x'.repeat(501), cookie),
      await takeBack(party, cookie),
      await app.vouch(party, guest, {}, cookie),
      await app.get(`${party.address}/host/cancel`, cookie),
      await app.get(`${party.address}/host/guests/confirm?id=${guest.id}`, cookie),
      ...(cookie === guest.cookie
        ? []
        : [
            await app.confirm(guest, {}, cookie),
            await app.get(`${party.address}/reply/confirm`, cookie)
          ])
    ];
    for (const [index, { status, body }] of answers.entries()) {
      expect({ who, status }).toEqual({ who, status: 404 });
      (bodies[index] ??= new Set()).add(
        plain(body).replace(/<input type="hidden" name="page"[^>]*>/g, '')
      );
    }
  }
  expect(bodies.map(({ size }) => size)).toEqual(Array(8).fill(1));
  expect([await app.readEvent(party), await app.read(guest)]).toEqual(before);

  // The own host finds nobody of another event, and a guest confirms only the own response.
  for (const id of [foreign.id, randomUUID(), 'x', '']) {
    const path = `${party.address}/host/guests/confirm?id=${id}`;
    const { status } = await app.post(path, await app.statesOf(party.address), party.cookie);
    expect([303, 404]).toContain(status);
  }
  for (const id of [foreign.id, randomUUID(), 'x', '']) {
    expect((await app.confirm(guest, { id })).status).toBe(404);
  }
  const unconfirmed = await app.query(
    'select 1 from response join event on event.id = event_id where confirmed_at <= rescheduled_at'
  );
  expect(unconfirmed).toHaveLength(2);
});

test('a form of another website changes nothing', async () => {
  const party = await invite();
  const guest = await app.respond(party.address);
  expect((await save(party, NEXT)).status).toBe(303);
  const before = [await app.readEvent(party), await app.read(guest)];
  const state = await app.statesOf(party.address);
  for (const [path, fields, cookie] of [
    ['/host/cancel?/cancel', {}, party.cookie],
    ['/host/cancel?/reinstate', {}, party.cookie],
    [`/host/guests/confirm?id=${guest.id}`, state, party.cookie],
    ['/reply/confirm', { id: guest.id, ...state }, guest.cookie]
  ] as [string, Record<string, string>, string][]) {
    const answer = await app.post(`${party.address}${path}`, fields, cookie, 'https://a.example');
    expect(answer.status).toBe(403);
  }
  expect([await app.readEvent(party), await app.read(guest)]).toEqual(before);
});

describe('the message of a cancellation', () => {
  test('has at most 500 characters, and a longer one stays in the form', async () => {
    const party = await invite();
    const long = await cancel(party, `${'x'.repeat(500)}y`);
    expect(long.status).toBe(400);
    expect(long.body).toContain(`>${'x'.repeat(500)}y</textarea>`);
    expect(long.body).toContain('500 characters at most');
    expect((await app.readEvent(party)).status).toBe('published');
    const huge = await cancel(party, 'z'.repeat(9_000));
    expect(huge.status).toBe(400);
    expect(huge.body.length).toBeLessThan(long.body.length + 2_000);
    // An emoji counts as one character, a line break of a browser, too.
    const message = `${'🎉'.repeat(498)}\r\nx`;
    expect((await cancel(party, message)).status).toBe(303);
    expect((await app.readEvent(party)).cancelMessage).toBe(message.replace('\r\n', '\n'));
  });

  test.each([
    ['nothing', '', null],
    ['only spaces and lines', ' \r\n \r\n', null],
    ['only characters that nobody sees', '\u200b\u202e', null],
    ['control characters', 'We\u0000 are\u0007 ill\u001b', 'We are ill']
  ])('with %s', async (_, message, stored) => {
    const party = await invite();
    expect((await cancel(party, message)).status).toBe(303);
    expect(await app.readEvent(party)).toMatchObject({
      status: 'cancelled',
      cancelMessage: stored
    });
    expect((await app.get(party.address)).body).toContain('Cancelled');
  });

  test('is always text, for guests and for the host', async () => {
    const party = await invite();
    const message =
      '<script>alert(1)</script>\n<b>Sorry</b> https://a.example/x javascript:alert(1)';
    expect((await cancel(party, message)).status).toBe(303);
    const pages = [
      await app.get(party.address),
      await app.get(`${party.address}/host`, party.cookie),
      await app.get(`${party.address}/host/cancel`, party.cookie),
      // A second device, with another message. The first one stays.
      await cancel(party, '<i>Other</i>')
    ];
    for (const { body } of pages) {
      expect(body).not.toMatch(/<script>alert|<b>Sorry|<i>Other/);
      expect(body).not.toMatch(/href="(https:\/\/a\.example|javascript:)/);
    }
    expect(pages[0]?.body).toContain('&lt;b>Sorry&lt;/b>');
    expect(pages[3]?.status).toBe(409);
    expect((await app.readEvent(party)).cancelMessage).toBe(message);
  });
});

describe('what chats read', () => {
  test.each([
    ['en-GB', 'Cancelled: Summer', 'Hosted by Ada'],
    ['de-CH', 'Abgesagt: Summer', 'Es lädt ein: Ada']
  ])(
    'in %s says that an event is cancelled, but not why, until that is taken back',
    async (locale, title, host) => {
      const party = await invite({ title: 'Summer', hostName: 'Ada', locale });
      const before = await chatOf(party);
      expect(before.title).toBe('Summer');
      expect((await cancel(party, 'The cat is ill')).status).toBe(303);
      const { image, ...texts } = await chatOf(party);
      const [word] = title.split(' ');
      const date = formatEventDate(START, 'Europe/Zurich', locale);
      expect(texts).toEqual({ title, description: `${word} ${date}. ${host}` });
      expect(image).toBe(before.image);
      expect(headOf((await app.get(party.address)).body)).not.toContain('cat is ill');
      expect((await takeBack(party)).status).toBe(303);
      expect(await chatOf(party)).toEqual(before);
    }
  );
});

test('the old place stands on the invitation only', async () => {
  const party = await invite({ locationName: 'Old barn', address: 'Old lane 1' });
  const guest = await app.respond(party.address);
  expect((await save(party, { location: 'Cellar', address: '', ...NEXT })).status).toBe(303);
  const page = (await app.get(party.address)).body;
  expect(page).toContain('Old barn');
  expect(page).toContain('Old lane 1');
  expect(headOf(page)).not.toMatch(/Old barn|Old lane|Cellar/);
  for (const [path, cookie] of [
    ['/host', party.cookie],
    ['/host/guests', party.cookie],
    ['/host/edit', party.cookie],
    ['/reply', guest.cookie],
    ['/reply/confirm', guest.cookie]
  ] as const) {
    expect((await app.get(`${party.address}${path}`, cookie)).body).not.toContain('Old barn');
  }
  // The text for sending has neither the old nor the new one.
  const host = (await app.get(`${party.address}/host`, party.cookie)).body;
  const [message = ''] = /New date:[^<]*/.exec(host) ?? [];
  expect(message).toContain(party.address);
  expect(message).not.toMatch(/Old barn|Old lane|Cellar/);
  // Forms that are refused do not write it either.
  await save(party, { title: '', location: 'Third hall' });
  await cancel(party, 'Private reason');
  expect(app.output()).not.toMatch(/Old barn|Old lane|Cellar|Third hall|Private/);
});

test('changes before publishing are no news, and make nothing unconfirmed', async () => {
  const party = await invite({ status: 'draft', locationName: 'First barn' });
  const changed = await save(party, { of: 'draft', location: 'Garden', ...NEXT });
  expect(changed.status).toBe(303);
  expect((await app.post(`${party.address}/host/preview`, {}, party.cookie)).status).toBe(303);
  expect(await app.readEvent(party)).toMatchObject({
    ...{ status: 'published', previousDetails: null, detailsChangedAt: null, rescheduledAt: null }
  });
  const { body } = await app.get(party.address);
  expect(body).not.toMatch(/Changed on|First barn/);
});

test('a draft can be neither cancelled nor taken back', async () => {
  const draft = await invite({ status: 'draft' });
  expect((await cancel(draft)).status).not.toBe(200);
  await takeBack(draft);
  expect((await app.readEvent(draft)).status).toBe('draft');
});

test('the printed invitation has the date of now, and none exists for a cancelled event', async () => {
  const party = await invite();
  const print = () =>
    Promise.all(
      ['card', 'sheet'].map((name) => app.get(`${party.address}/host/print/${name}`, party.cookie))
    );
  expect((await save(party, NEXT)).status).toBe(303);
  const day = formatEventDate(new Date(START.getTime() + DAY), 'Europe/Zurich', 'en-GB');
  for (const { status, body } of await print()) {
    expect(status).toBe(200);
    expect(visibleText(body)).toContain(day.split(', ')[1]);
  }
  await cancel(party);
  for (const { status } of await print()) expect(status).toBe(404);
  expect((await app.get(`${party.address}/host`, party.cookie)).body).not.toContain('/print/');
  await takeBack(party);
  for (const { status } of await print()) expect(status).toBe(200);
});
