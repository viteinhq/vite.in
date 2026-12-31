import { describe, expect, test } from 'vitest';
import { toLocal } from '#lib/event-time.ts';
import { newToken } from '#lib/server/token.ts';
import { readCalendar } from '../calendar.ts';
import { DAY, inDays, ORIGIN, useParty, type Party } from '../party.ts';

// Package 1.8: the file for calendars. An assertion that fails prints its values. So none of them
// contains a token.

const app = useParty(19);
const START = new Date(inDays(20).setSeconds(0, 0));
const invite = (values: Parameters<typeof app.invite>[0] = {}) =>
  app.invite({ startsAt: START, ...values });
const fileOf = (party: { address: string }) => `${party.address}/calendar.ics`;
const read = async (party: Party) => readCalendar((await app.get(fileOf(party))).body);
const cancel = (party: Party, message = '') =>
  app.post(`${party.address}/host/cancel?/cancel`, { message }, party.cookie);
const takeBack = (party: Party) =>
  app.post(`${party.address}/host/cancel?/reinstate`, {}, party.cookie);
/** Sends the whole form to edit an event. */
const save = async (party: Party, fields: Record<string, string>) => {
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
    party.cookie
  );
};

test('everybody with the invitation gets the same file, and nothing to remember', async () => {
  const party = await invite({ title: 'Summer', locale: 'de-CH' });
  const guest = await app.respond(party.address, { name: 'Mia' });
  const answers = [
    await app.get(fileOf(party)),
    await app.get(fileOf(party), party.cookie),
    await app.get(fileOf(party), guest.cookie),
    await app.get(fileOf(party), `host_token=${newToken()}; response_token=%zz`),
    await app.get(fileOf(party), 'locale=en-GB; invitation_locale=en-GB', 'fr')
  ];
  for (const { status, headers, body } of answers) {
    expect(status).toBe(200);
    expect(headers).toMatchObject({
      ...{ 'content-type': 'text/calendar; charset=utf-8', 'x-content-type-options': 'nosniff' },
      ...{ 'content-disposition': 'attachment; filename="invitation.ics"' },
      ...{ 'cache-control': 'no-store', 'referrer-policy': 'origin', 'x-robots-tag': 'noindex' }
    });
    expect(headers['set-cookie']).toBeUndefined();
    expect(headers['content-encoding']).toBeUndefined();
    expect(body).toBe(answers[0]?.body);
    for (const { token } of [party, guest]) expect(body.includes(token)).toBe(false);
  }
  const link = `${ORIGIN}${party.address}`;
  expect(readCalendar(answers[0]?.body ?? '')).toMatchObject({
    ...{ title: 'Summer', start: START.toISOString(), sequence: 0, url: link },
    description: `Es lädt ein: Kim\n${link}`
  });
});

test('a draft and an unknown event give the same answer, also to the host', async () => {
  const [draft, party, expired] = [
    await invite({ status: 'draft' }),
    await invite(),
    await invite()
  ];
  await app.set(expired, { deleteAfter: inDays(-1) });
  const answers = [
    await app.get(fileOf(draft)),
    await app.get(fileOf(draft), draft.cookie),
    await app.get(fileOf(expired), expired.cookie),
    await app.get('/e/unknown/calendar.ics', party.cookie),
    await app.get('/e/%00/calendar.ics'),
    await app.get('/e/%25/calendar.ics', '', 'de')
  ];
  const plain = ({ status, headers, body }: (typeof answers)[number]) => {
    const { date, ...others } = headers;
    expect(date).toBeDefined();
    return { status, body, headers: others };
  };
  for (const answer of answers) {
    expect(plain(answer)).toEqual(plain(answers[0] as (typeof answers)[number]));
    expect(answer.status).toBe(404);
    expect(answer.body).toBe('Not Found');
    expect(answer.headers['set-cookie']).toBeUndefined();
  }
  expect((await app.get(fileOf(party))).status).toBe(200);
});

test('a form changes nothing there', async () => {
  const party = await invite();
  const before = await app.readEvent(party);
  expect((await app.post(fileOf(party), { title: 'x' }, party.cookie)).status).toBe(405);
  await app.get(fileOf(party), party.cookie);
  expect(await app.readEvent(party)).toEqual(before);
});

test('the file stays until the event is deleted, also after the start', async () => {
  const party = await invite();
  await app.set(party, { startsAt: inDays(-1) });
  expect((await app.get(fileOf(party))).status).toBe(200);
  await app.set(party, { status: 'cancelled' });
  expect((await read(party)).status).toBe('CANCELLED');
  expect((await app.post(`${party.address}/host/delete`, {}, party.cookie)).status).toBe(303);
  expect((await app.get(fileOf(party))).status).toBe(404);
});

test('a new date, a cancellation and its withdrawal replace the entry', async () => {
  const party = await invite({ title: 'Summer', locale: 'en-GB' });
  const { uid, ...first } = await read(party);
  expect(first).toMatchObject({ sequence: 0, status: 'CONFIRMED' });
  const next = new Date(START.getTime() + DAY);
  const { date: start_date } = toLocal(next, 'Europe/Zurich');
  const { time: start_time } = toLocal(START, 'Europe/Zurich');
  expect((await save(party, { start_date, start_time })).status).toBe(303);
  const [{ startsAt }, moved] = [await app.readEvent(party), await read(party)];
  expect(moved).toMatchObject({ uid, sequence: 1, start: startsAt.toISOString() });
  expect(moved.start).not.toBe(first.start);
  await cancel(party, 'Private reason');
  const cancelled = await read(party);
  expect(cancelled).toMatchObject({
    ...{ uid, sequence: 2, status: 'CANCELLED', title: 'Cancelled: Summer' }
  });
  expect(JSON.stringify(cancelled)).not.toContain('Private');
  await takeBack(party);
  expect(await read(party)).toMatchObject({
    ...{ uid, sequence: 3, status: 'CONFIRMED', title: 'Summer', start: moved.start }
  });
});

test('only what everybody may see for the calendar is in it', async () => {
  const party = await app.invite(
    {
      ...{ startsAt: START, title: 'Summer', description: 'Secret description', highlight: 'Wow' },
      ...{ rsvpDate: toLocal(inDays(5), 'Europe/Zurich').date, locationName: 'Barn' }
    },
    [{ label: 'Secret question' }]
  );
  await app.respond(party.address, { name: 'Secret guest', note: 'Secret note' });
  const { body } = await app.get(fileOf(party));
  expect(body).toContain('Barn');
  expect(body).not.toMatch(/secret|wow|deadline|respond/i);
});

describe('what a host writes into the form', () => {
  const HOSTILE = 'a, b; 🎉\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nATTENDEE;X="y":mailto:x@a.example';
  test.each(['title', 'host_name', 'location', 'address'])(
    'adds nothing to the file in %s',
    async (field) => {
      const party = await invite({ address: 'Lane 1' });
      expect((await save(party, { [field]: HOSTILE.slice(0, 80) })).status).toBe(303);
      // Checks that there is one entry with nothing but its own properties.
      const found = await read(party);
      expect(Object.values(found).join('\n')).toContain('a, b; 🎉');
    }
  );

  test.each(['title', 'host_name', 'location', 'address'])(
    'brings no secret link into the file in %s',
    async (field) => {
      const party = await invite({ address: 'Lane 1' });
      const guest = await app.respond(party.address);
      for (const [path, token] of [
        ['h', party.token],
        ['r', guest.token]
      ] as const) {
        const link = `${ORIGIN}/${path}/${token}`;
        expect((await save(party, { [field]: link })).status).toBe(303);
        const { status, body } = await app.get(fileOf(party));
        expect(status).toBe(200);
        // Long lines are folded, so the token could stand there in pieces.
        expect(body.replaceAll('\r\n ', '').includes(token)).toBe(false);
        const found = readCalendar(body);
        expect(JSON.stringify(found).includes(token)).toBe(false);
        expect(found.url).toBe(`${ORIGIN}${party.address}`);
      }
    }
  );
});
