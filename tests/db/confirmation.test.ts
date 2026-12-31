import { parse } from 'csv-parse/sync';
import { describe, expect, test } from 'vitest';
import { toInstant, toLocal } from '#lib/event-time.ts';
import type { event } from '#lib/server/db/schema.ts';
import { DAY, inDays, useParty, type Guest, type Party } from '../party.ts';
import { formFields, visibleText } from '../text.ts';
import { POSTGRES_VERSIONS } from './postgres.ts';

// What a new date and a cancellation mean for the guests, through the forms of the app.

const ZONE = 'Europe/Zurich';
const NEXT_DAY = toLocal(inDays(21), ZONE).date;
type Fields = Record<string, string>;
type Changes = Partial<typeof event.$inferInsert>;

/** What the form of the host contains for an event. */
const formOf = (it: typeof event.$inferSelect): Fields => {
  const start = toLocal(it.startsAt, it.timezone);
  const end = it.endsAt && toLocal(it.endsAt, it.timezone);
  return {
    ...{ of: 'published', title: it.title, host_name: it.hostName, locale: 'en-GB' },
    ...{ start_date: start.date, start_time: start.time, time_zone: it.timezone },
    ...{ end_date: end?.date ?? '', end_time: end?.time ?? '' },
    ...{ location: it.locationName ?? '', address: it.address ?? '', allow_maybe: 'on' },
    ...{ max_companions: String(it.maxCompanions), rsvp_date: it.rsvpDate ?? '' },
    ...{ silence_means: it.silenceMeans },
    moving_deadline: it.rsvpDate === start.date ? start.date : ''
  };
};

describe.each(POSTGRES_VERSIONS)('a new date and a cancellation on Postgres %i', (version) => {
  const app = useParty(version);
  /** The form has no seconds. So an event as the app stores it has none either. */
  const invite = (values: Parameters<typeof app.invite>[0] = {}) =>
    app.invite({ startsAt: new Date(inDays(20).setSeconds(0, 0)), ...values });
  const save = async (party: Party, fields: Fields = {}, cookie = party.cookie) =>
    app.post(
      `${party.address}/host/edit`,
      {
        ...formOf(await app.readEvent(party)),
        ...(await app.statesOf(party.address)),
        ...fields
      },
      cookie
    );
  const cancel = (party: Party, message = '', cookie = party.cookie) =>
    app.post(`${party.address}/host/cancel?/cancel`, { message }, cookie);
  const takeBack = (party: Party, cookie = party.cookie) =>
    app.post(`${party.address}/host/cancel?/reinstate`, {}, cookie);
  const textOf = async (path: string, cookie = '') =>
    visibleText((await app.get(path, cookie)).body);
  const numbers = async (party: Party) => {
    const text = await textOf(`${party.address}/host`, party.cookie);
    return [...text.matchAll(/of these not confirmed: (\d+)/g)].map(([, count]) => Number(count));
  };
  const at = (days: number, time = '18:00') => ({
    start_date: toLocal(inDays(days), ZONE).date,
    start_time: time
  });
  /** The host moves the start by exactly one day more than the last time. */
  const move = async (party: Party, days: number) => {
    expect((await save(party, at(days))).status).toBe(303);
  };
  const MOVED = 'The date has changed. Does it still suit you?';
  const BACK = 'The party is taking place after all. Are you coming?';
  const asks = async (guest: Guest) => {
    const text = await textOf(`${guest.address}/reply`, guest.cookie);
    return [MOVED, BACK].filter((question) => text.includes(question));
  };

  test('moved, confirmed and moved again, status and numbers are right after each step', async () => {
    const party = await invite();
    const [yes, maybe, no, other] = [
      await app.respond(party.address, { name: 'Ada', companion_adults: '2' }),
      await app.respond(party.address, { name: 'Bob', status: 'maybe' }),
      await app.respond(party.address, { name: 'Cem', status: 'no' }),
      await app.respond(party.address, { name: 'Dan' })
    ];
    const asked = async () => [
      await asks(yes),
      await asks(maybe),
      await asks(no),
      await asks(other)
    ];
    expect(await numbers(party)).toEqual([]);
    expect(await asked()).toEqual([[], [], [], []]);

    await move(party, 21);
    // The persons, with everybody they bring. Those who do not come are asked nothing.
    expect(await numbers(party)).toEqual([4, 1]);
    expect(await asked()).toEqual([[MOVED], [MOVED], [], [MOVED]]);

    expect((await app.confirm(yes)).status).toBe(303);
    expect(await numbers(party)).toEqual([1, 1]);
    expect(await asked()).toEqual([[], [MOVED], [], [MOVED]]);
    // Whoever stores the response again has seen the date, too, also without any change.
    expect((await app.change(other, { name: 'Dan' })).status).toBe(303);
    expect(await numbers(party)).toEqual([1]);
    // Saying no needs no confirmation.
    expect((await app.change(maybe, { name: 'Bob', status: 'no' })).status).toBe(303);
    expect(await numbers(party)).toEqual([]);

    await move(party, 22);
    expect(await numbers(party)).toEqual([4]);
    expect(await asked()).toEqual([[MOVED], [], [], [MOVED]]);
    expect((await app.vouch(party, yes)).status).toBe(303);
    expect(await numbers(party)).toEqual([1]);
    // Back to a date that was confirmed before is a new date all the same.
    await move(party, 21);
    expect(await numbers(party)).toEqual([4]);
  });

  test('the file says for each person whether the date is confirmed', async () => {
    const party = await invite();
    const ada = await app.respond(party.address, { name: 'Ada', companion_adults: '1' });
    await app.respond(party.address, { name: 'Bob', status: 'maybe' });
    await app.respond(party.address, { name: 'Cem', status: 'no' });
    const file = async () => {
      const { body } = await app.get(`${party.address}/host/guests/export`, party.cookie);
      const rows = parse<Fields>(body, { bom: true, columns: true, record_delimiter: '\r\n' });
      return rows.map((row) => row['Not confirmed']);
    };
    expect(await file()).toEqual(['', '', '', '']);
    await move(party, 21);
    expect((await file()).sort()).toEqual(['', 'Yes', 'Yes', 'Yes']);
    expect((await app.vouch(party, ada)).status).toBe(303);
    expect((await file()).sort()).toEqual(['', '', '', 'Yes']);
  });

  test('the host reads who brings more than is allowed now, and nobody is taken away', async () => {
    const party = await invite();
    const ada = await app.respond(party.address, { name: 'Ada', companion_adults: '3' });
    await app.respond(party.address, { name: 'Bob', companion_adults: '1' });
    await app.enter(party, { name: 'Rosa', companion_adults: '3' });
    const read = () => textOf(`${party.address}/host`, party.cookie);
    expect(await read()).not.toContain('More companions than you allow now');
    expect((await save(party, { max_companions: '1' })).status).toBe(303);
    const text = await read();
    expect(text).toContain('More companions than you allow now (1 at most)');
    expect(text).toContain('Ada with 3');
    expect(text).not.toMatch(/(Bob|Rosa) with/);
    expect((await app.read(ada))?.companionAdults).toBe(3);
  });

  test.each<[string, Changes, Fields, Changes, boolean]>([
    ['another title', {}, { title: 'Partly' }, { title: 'Partly' }, false],
    ['another description', {}, { description: 'Cake' }, { description: 'Cake' }, false],
    ['fewer companions', {}, { max_companions: '0' }, { maxCompanions: 0 }, false],
    ['another place', {}, { location: 'Barn' }, { locationName: 'Barn' }, true],
    ['no place any more', { locationName: 'Barn' }, { location: '' }, { locationName: null }, true],
    [
      'another end',
      {},
      { end_date: NEXT_DAY, end_time: '02:00' },
      { endsAt: toInstant(NEXT_DAY, '02:00', ZONE) as Date },
      true
    ],
    [
      'no end any more',
      { endsAt: new Date(inDays(20.2).setSeconds(0, 0)) },
      { end_date: '', end_time: '' },
      { endsAt: null },
      true
    ]
  ])('%s needs no confirmation', async (_, before, fields, after, isShown) => {
    const party = await invite();
    await app.set(party, before);
    const guest = await app.respond(party.address);
    // The value itself. The clock of the app writes one time here, and the one of Postgres the other.
    expect(await app.readEvent(party)).not.toMatchObject(after);
    expect((await save(party, fields)).status).toBe(303);
    expect(await app.readEvent(party)).toMatchObject(after);
    expect(await numbers(party)).toEqual([]);
    expect(await asks(guest)).toEqual([]);
    expect((await textOf(party.address)).includes('Changed on')).toBe(isShown);
  });

  test('a time zone with another moment moves the start, one with the same moment does not', async () => {
    const party = await invite({ timezone: 'Europe/Zurich' });
    await app.respond(party.address);
    expect((await save(party, { time_zone: 'Europe/Berlin' })).status).toBe(303);
    expect(await numbers(party)).toEqual([]);
    expect(await textOf(party.address)).toContain('Time zone');
    expect((await save(party, { time_zone: 'Asia/Tokyo' })).status).toBe(303);
    expect(await numbers(party)).toEqual([1]);
  });

  test('reading changes nothing', async () => {
    const party = await invite();
    const guest = await app.respond(party.address);
    await move(party, 21);
    const everything = () =>
      app.query(
        `select event.*, response.* from response join event on event.id = event_id
         where event.id = $1`,
        [party.id]
      );
    const before = await everything();
    const pages: [string, string][] = [
      [`/reply/confirm?id=${guest.id}`, guest.cookie],
      ['/reply/confirm', guest.cookie],
      ['/reply', guest.cookie],
      ['', guest.cookie],
      [`/host/guests/confirm?id=${guest.id}`, party.cookie],
      ['/host/cancel', party.cookie],
      ['/host/cancel?/cancel', party.cookie],
      ['/host/cancel?/reinstate', party.cookie]
    ];
    for (const [path, cookie] of pages) {
      expect((await app.get(`${party.address}${path}`, cookie)).status).toBe(200);
      expect(await everything()).toEqual(before);
    }
    expect(await numbers(party)).toEqual([1]);
  });

  test('a year later, the data is deleted a year later, and guests read that', async () => {
    const party = await invite();
    const before = await app.readEvent(party);
    const { date } = toLocal(before.startsAt, ZONE);
    const next = `${Number(date.slice(0, 4)) + 1}${date.slice(4)}`;
    expect((await save(party, { start_date: next })).status).toBe(303);
    const after = await app.readEvent(party);
    const moved = after.startsAt.getTime() - before.startsAt.getTime();
    expect(moved).toBeGreaterThan(364 * DAY);
    expect(after.deleteAfter.getTime() - before.deleteAfter.getTime()).toBe(moved);
    const kept = (time: Date) =>
      new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeZone: ZONE }).format(time);
    const text = await textOf(party.address);
    const [day] = /\d+ \w+ \d{4}/.exec(kept(after.deleteAfter)) ?? [];
    expect(text).toMatch(new RegExp(`kept until \\w+, ${day}`));
  });

  test('a cancellation that is taken back loses nobody, and guests are asked again', async () => {
    const party = await invite();
    const [ada, cem] = [
      await app.respond(party.address, { name: 'Ada', companion_adults: '1', note: 'Cake' }),
      await app.respond(party.address, { name: 'Cem', status: 'no' })
    ];
    const stored = async () => [await app.read(ada), await app.read(cem)];
    const before = await stored();
    const { deleteAfter } = await app.readEvent(party);

    expect((await cancel(party, 'We are ill.\r\nSorry!')).status).toBe(303);
    expect(await app.readEvent(party)).toMatchObject({
      ...{ status: 'cancelled', cancelMessage: 'We are ill.\nSorry!', deleteAfter }
    });
    expect(await textOf(party.address)).toContain('Cancelled');
    expect(await asks(ada)).toEqual([]);
    expect(await stored()).toEqual(before);

    expect((await takeBack(party)).status).toBe(303);
    expect(await app.readEvent(party)).toMatchObject({
      ...{ status: 'published', cancelMessage: null, deleteAfter }
    });
    expect(await stored()).toEqual(before);
    expect(await asks(ada)).toEqual([BACK]);
    expect(await asks(cem)).toEqual([]);
    expect(await numbers(party)).toEqual([2]);
    // Once more changes nothing: whoever has confirmed since then is not asked again.
    expect((await app.confirm(ada)).status).toBe(303);
    expect((await takeBack(party)).status).toBe(303);
    expect(await asks(ada)).toEqual([]);

    // The last of both decides about the question.
    await move(party, 23);
    expect(await asks(ada)).toEqual([MOVED]);
    await cancel(party);
    await takeBack(party);
    expect(await asks(ada)).toEqual([BACK]);
  });

  test('a cancellation can be taken back until the start, and only then', async () => {
    const party = await invite();
    await cancel(party);
    await app.set(party, { startsAt: inDays(-1 / 24) });
    expect((await takeBack(party)).status).toBe(409);
    expect((await app.readEvent(party)).status).toBe('cancelled');
    const page = await app.get(`${party.address}/host/cancel`, party.cookie);
    expect(page.body).not.toContain('?/reinstate');
    expect(visibleText(page.body)).toContain('You can no longer take back the cancellation');
    const started = await invite();
    await app.set(started, { startsAt: inDays(-1 / 24) });
    expect((await cancel(started)).status).toBe(409);
    expect((await app.readEvent(started)).status).toBe('published');
  });

  const turns: [string, (party: Party) => Promise<void>][] = [
    ['the date has moved', (party) => move(party, 21)],
    [
      'the event was cancelled and takes place after all',
      async (party) => {
        expect((await cancel(party)).status).toBe(303);
        expect((await takeBack(party)).status).toBe(303);
      }
    ]
  ];
  describe.each(turns)('a form from before %s', (_, turn) => {
    test('stores no response, shows the date as it is now, and keeps everything', async () => {
      const party = await invite();
      const guest = await app.respond(party.address, { name: 'Ada' });
      const { date_state = '' } = await app.statesOf(party.address);
      await turn(party);
      const before = await app.read(guest);
      const typed = { name: 'Adalina', note: 'Two cakes', companion_adults: '2', status: 'yes' };
      const answers = {
        new: (await app.respond(party.address, { ...typed, date_state })).answer,
        own: await app.change(guest, { ...typed, date_state }),
        missing: await app.change(guest, { ...typed, date_state: '' }),
        invalid: (await app.respond(party.address, { ...typed, date_state: '<b>' })).answer
      };
      const { startsAt } = await app.readEvent(party);
      const day = String(Number(toLocal(startsAt, ZONE).date.slice(8)));
      const { date_state: now = '' } = await app.statesOf(party.address);
      expect(now).not.toBe(date_state);
      for (const [name, { status, body }] of Object.entries(answers)) {
        expect({ name, status }).toEqual({ name, status: 409 });
        expect(visibleText(body)).toContain('Your response is not stored yet.');
        expect(visibleText(body)).toMatch(new RegExp(`\\b${day}\\b`));
        expect(body).toContain('value="Adalina"');
        expect(body).toContain('>Two cakes</textarea>');
        expect(body).toMatch(/name="companion_adults"[^>]*value="2"/);
        // Sent once more, it is about the date that the guest sees now.
        expect(body).toContain(`name="date_state" value="${now}"`);
      }
      expect(await app.read(guest)).toEqual(before);
      expect(
        await app.query('select 1 from response where event_id = $1', [party.id])
      ).toHaveLength(1);
      expect(await asks(guest)).toHaveLength(1);
      // The form in the answer works.
      expect((await app.change(guest, { ...typed, date_state: now })).status).toBe(303);
      expect(await app.read(guest)).toMatchObject({ guestName: 'Adalina', note: 'Two cakes' });
      expect(await asks(guest)).toEqual([]);
    });

    test('declines nothing either, until the guest has seen the date', async () => {
      const party = await invite();
      const guest = await app.respond(party.address);
      const { date_state = '' } = await app.statesOf(party.address);
      await turn(party);
      expect((await app.change(guest, { status: 'no', date_state })).status).toBe(409);
      expect((await app.read(guest))?.status).toBe('yes');
    });

    test('confirms nothing, for the guest and for the host', async () => {
      const party = await invite();
      const guest = await app.respond(party.address);
      await move(party, 25);
      const { date_state = '' } = await app.statesOf(party.address);
      await turn(party);
      for (const state of [date_state, '', '<b>', 'x'.repeat(22)]) {
        const answers = [
          await app.confirm(guest, { date_state: state }),
          await app.vouch(party, guest, { date_state: state })
        ];
        for (const { status, body } of answers) {
          expect(status).toBe(409);
          expect(visibleText(body)).toMatch(/Nothing is (confirmed|stored) yet/);
        }
      }
      expect(await asks(guest)).toHaveLength(1);
      expect(await numbers(party)).toEqual([1]);
    });

    test('of the host enters and corrects no status, and keeps what was typed', async () => {
      const party = await invite();
      const guest = await app.respond(party.address, { status: 'maybe' });
      const { date_state = '' } = await app.statesOf(party.address);
      await turn(party);
      const typed = { companion_adults: '2', adult_names: 'Eva\nFred', date_state };
      const entered = await app.enter(party, { name: 'Rosalind', ...typed });
      const corrected = await app.correct(party, guest, { status: 'yes', ...typed });
      for (const { status, body } of [entered, corrected]) {
        expect(status).toBe(409);
        expect(visibleText(body)).toContain('Nothing is stored yet.');
        expect(body).toContain('>Eva\nFred</textarea>');
        expect(body).toMatch(/name="companion_adults"[^>]*value="2"/);
      }
      expect(entered.body).toContain('value="Rosalind"');
      expect((await app.read(guest))?.status).toBe('maybe');
      expect(
        await app.query('select 1 from response where event_id = $1 and added_by_host', [party.id])
      ).toEqual([]);
      // Only the companions say nothing about the date. They are stored, and confirm nothing.
      expect((await app.correct(party, guest, { status: 'maybe', ...typed })).status).toBe(303);
      expect((await app.read(guest))?.companionAdults).toBe(2);
      expect(await asks(guest)).toHaveLength(1);
      // Another status that the host has heard for this date is a confirmation.
      expect((await app.correct(party, guest, { status: 'yes' })).status).toBe(303);
      expect(await asks(guest)).toEqual([]);
      expect(await numbers(party)).toEqual([]);
    });
  });

  test('a form from before the cancellation is explained and never counts', async () => {
    const party = await invite();
    const guest = await app.respond(party.address, { status: 'maybe' });
    const { date_state = '' } = await app.statesOf(party.address);
    await cancel(party, 'We are ill.');
    const answers = [
      (await app.respond(party.address, { name: 'Bob', date_state })).answer,
      await app.change(guest, { status: 'yes', date_state })
    ];
    for (const { status, body } of answers) {
      expect(status).toBe(409);
      expect(visibleText(body)).toContain('The party is cancelled. You can no longer respond.');
      expect(body).not.toContain('name="status"');
    }
    expect((await app.read(guest))?.status).toBe('maybe');
    expect(await app.query('select 1 from response where event_id = $1', [party.id])).toHaveLength(
      1
    );
  });

  describe('a deadline', () => {
    const YEAR = new Date().getFullYear() + 1;
    const june = async (rsvpDate: string) => {
      const party = await invite();
      const fields = { start_date: `${YEAR}-06-05`, start_time: '18:00', rsvp_date: rsvpDate };
      expect((await save(party, fields)).status).toBe(303);
      return party;
    };
    const read = async (party: Party) => {
      const { rsvpDate, rsvpDeadline, startsAt } = await app.readEvent(party);
      return { rsvpDate, ends: rsvpDeadline?.getTime() === startsAt.getTime() };
    };

    test('on the day of the start follows it, to another time and to another day', async () => {
      const party = await june(`${YEAR}-06-05`);
      expect(await read(party)).toEqual({ rsvpDate: `${YEAR}-06-05`, ends: true });
      for (const start_time of ['17:00', '20:00']) {
        expect((await save(party, { start_time })).status).toBe(303);
        expect(await read(party)).toEqual({ rsvpDate: `${YEAR}-06-05`, ends: true });
      }
      expect((await save(party, { start_date: `${YEAR}-06-12` })).status).toBe(303);
      expect(await read(party)).toEqual({ rsvpDate: `${YEAR}-06-12`, ends: true });
    });

    test('before the day of the start keeps its date, and never ends after the start', async () => {
      const party = await june(`${YEAR}-06-01`);
      expect((await save(party, { start_date: `${YEAR}-06-12` })).status).toBe(303);
      expect(await read(party)).toEqual({ rsvpDate: `${YEAR}-06-01`, ends: false });
      const early = await save(party, { start_date: `${YEAR}-05-20` });
      expect(early.status).toBe(400);
      expect(early.body).toMatch(
        /name="rsvp_date"[^>]*aria-invalid="true"|aria-invalid="true"[^>]*name="rsvp_date"/
      );
      expect((await app.readEvent(party)).startsAt.getUTCMonth()).toBe(5);
    });

    test.each<[string, Fields, string]>([
      ['to a later day', { start_date: `${YEAR}-06-12` }, `${YEAR}-06-12`],
      ['to an earlier day', { start_date: `${YEAR}-06-02` }, `${YEAR}-06-02`],
      [
        'to another day in another time zone',
        { start_date: `${YEAR}-06-06`, time_zone: 'Pacific/Auckland' },
        `${YEAR}-06-06`
      ]
    ])('that has moved with it %s stays when the same form arrives again', async (_, to, day) => {
      const party = await june(`${YEAR}-06-05`);
      expect((await save(party, { silence_means: 'no' })).status).toBe(303);
      const guest = await app.respond(party.address, { name: 'Ada' });
      const form = {
        ...formOf(await app.readEvent(party)),
        ...(await app.statesOf(party.address)),
        ...to
      };
      const send = (fields: Fields = {}) =>
        app.post(`${party.address}/host/edit`, { ...form, ...fields }, party.cookie);
      expect((await send()).status).toBe(303);
      const first = await app.readEvent(party);
      expect(first).toMatchObject({ rsvpDate: day, silenceMeans: 'no' });
      expect(first.rsvpDeadline).toEqual(first.startsAt);
      expect((await app.confirm(guest)).status).toBe(303);

      for (const round of [1, 2]) {
        const { status, headers } = await send();
        expect({ round, status, to: headers.location }).toEqual({
          ...{ round, status: 303, to: `${party.address}/host` }
        });
        // Nothing at all is written.
        expect(await app.readEvent(party)).toEqual(first);
      }
      expect(await asks(guest)).toEqual([]);

      // Somebody else has changed something in the meantime.
      expect((await save(party, { title: 'Garden party' })).status).toBe(303);
      const other = await app.readEvent(party);
      const late = await send();
      expect(late.status).toBe(409);
      expect(visibleText(late.body)).toContain('Garden party');
      expect(await app.readEvent(party)).toEqual(other);
    });

    /** A draft, or an event that guests know. */
    const KINDS = ['draft', 'published'] as const;
    /** The form as the page contains it. */
    const open = async (party: Party, of: string): Promise<Fields> => {
      const { body } = await app.get(`${party.address}/host/edit`, party.cookie);
      const form = formFields(body, 'moving_deadline');
      expect(form.of).toBe(of);
      return form;
    };
    const withDeadline = async (kind: (typeof KINDS)[number], deadline: string) => {
      const party = await invite({
        ...{ startsAt: new Date(`${YEAR}-06-05T16:00:00Z`), status: kind, rsvpDate: deadline }
      });
      const send = (form: Fields) => app.post(`${party.address}/host/edit`, form, party.cookie);
      return { party, send, form: await open(party, kind) };
    };

    test.each(KINDS)('of a %s event stays when its form arrives again', async (kind) => {
      for (const day of ['12', '02']) {
        const { party, send, form } = await withDeadline(kind, `${YEAR}-06-05`);
        const moved = { ...form, start_date: `${YEAR}-06-${day}` };
        expect((await send(moved)).status).toBe(303);
        const first = await app.readEvent(party);
        expect(first.rsvpDate).toBe(`${YEAR}-06-${day}`);
        expect((await send(moved)).status).toBe(303);
        expect(await app.readEvent(party)).toEqual(first);
      }
    });

    test.each(KINDS)(
      'of a %s event that somebody chooses is never lost unnoticed',
      async (kind) => {
        const { party, send, form } = await withDeadline(kind, `${YEAR}-06-05`);
        expect((await send({ ...form, start_date: `${YEAR}-06-12` })).status).toBe(303);
        // Two devices with the same title, and one of them also has another deadline.
        const both = { ...(await open(party, kind)), title: 'Fest' };
        expect((await send(both)).status).toBe(303);
        const late = await send({ ...both, rsvp_date: `${YEAR}-06-05` });
        expect(late.status).toBe(409);
        expect(late.body).toContain(`value="${YEAR}-06-05"`);
        expect((await app.readEvent(party)).rsvpDate).toBe(`${YEAR}-06-12`);
      }
    );

    test.each(KINDS)(
      'of a %s event that was earlier and is chosen anew is not taken for the same',
      async (kind) => {
        const { party, send, form } = await withDeadline(kind, `${YEAR}-06-03`);
        const moved = { ...form, start_date: `${YEAR}-06-12` };
        expect((await send({ ...moved, rsvp_date: `${YEAR}-06-12` })).status).toBe(303);
        expect((await send({ ...moved, rsvp_date: `${YEAR}-06-05` })).status).toBe(409);
        expect((await app.readEvent(party)).rsvpDate).toBe(`${YEAR}-06-12`);
      }
    );

    const june5 = `${YEAR}-06-05`;
    const again = ({ body }: { body: string }) => formFields(body, 'moving_deadline');

    test.each(KINDS)('of a %s event is the one that is chosen after a conflict', async (kind) => {
      const { party, send, form } = await withDeadline(kind, june5);
      expect((await send({ ...form, title: 'Fest' })).status).toBe(303);
      const late = await send({ ...form, start_date: `${YEAR}-06-12` });
      expect(late.status).toBe(409);
      expect(again(late)).toMatchObject({
        ...{ rsvp_date: `${YEAR}-06-12`, moving_deadline: `${YEAR}-06-12` }
      });
      expect((await send({ ...again(late), rsvp_date: june5 })).status).toBe(303);
      expect(await read(party)).toEqual({ rsvpDate: june5, ends: false });
    });

    test.each(KINDS)(
      'of a %s event that another device has stored, too, is still chosen',
      async (kind) => {
        const { party, send, form } = await withDeadline(kind, `${YEAR}-06-03`);
        const chosen = { ...form, rsvp_date: june5 };
        expect((await send(chosen)).status).toBe(303);
        const late = await send({ ...chosen, start_date: `${YEAR}-06-12` });
        expect(late.status).toBe(409);
        expect(again(late)).toMatchObject({ rsvp_date: june5, moving_deadline: '' });
        expect((await send(again(late))).status).toBe(303);
        expect(await read(party)).toEqual({ rsvpDate: june5, ends: false });
      }
    );

    test.each(KINDS)(
      'of a %s event can be chosen as it was after a problem or a conflict',
      async (kind) => {
        for (const status of [400, 409]) {
          const { party, send, form } = await withDeadline(kind, june5);
          const chosen = { ...form, start_date: `${YEAR}-06-12`, rsvp_date: `${YEAR}-06-03` };
          if (status === 409) expect((await send({ ...form, title: 'Fest' })).status).toBe(303);
          const refused = await send(status === 400 ? { ...chosen, title: '' } : chosen);
          expect(refused.status).toBe(status);
          expect(again(refused)).toMatchObject({
            ...{ rsvp_date: `${YEAR}-06-03`, moving_deadline: '' }
          });
          const last = { ...again(refused), title: 'Party', rsvp_date: june5 };
          expect((await send(last)).status).toBe(303);
          expect(await read(party)).toEqual({ rsvpDate: june5, ends: false });
        }
      }
    );

    /** The answers that the host gets before the last form. */
    const WAYS = [[], [400], [409], [400, 409]];
    const EARLY = `${YEAR}-06-01`;
    describe.each(KINDS)('of a %s event', (kind) => {
      test.each(
        WAYS.flatMap((way) =>
          ['12', '02'].flatMap((day) =>
            [june5, EARLY].map(
              (before) => [way.join(' and ') || 'nothing', day, before, way] as const
            )
          )
        )
      )(
        'is what the host sees, after %s, with the start on %s and at first %s',
        async (_, day, before, way) => {
          // Not touched, another one, and the day from the beginning.
          for (const choice of [undefined, `${YEAR}-06-03`, june5]) {
            const { party, send, form } = await withDeadline(kind, june5);
            if (way.includes(409)) {
              expect((await send({ ...form, title: 'Fest' })).status).toBe(303);
            }
            let page: Fields = { ...form, start_date: `${YEAR}-06-${day}`, rsvp_date: before };
            let isTouched = before !== june5;
            for (const status of way) {
              const refused = await send({ ...page, title: status === 400 ? '' : 'Party' });
              expect(refused.status).toBe(status);
              page = { ...again(refused), title: 'Party' };
            }
            if (choice !== undefined && choice !== page.rsvp_date) isTouched = true;
            const last = { ...page, rsvp_date: choice ?? page.rsvp_date ?? '' };
            // Changed and changed back on the same page is not touched. Nobody could tell.
            if (way.length === 0 && last.rsvp_date === june5) isTouched = false;
            const expected = isTouched ? last.rsvp_date : `${YEAR}-06-${day}`;
            const stored = await app.readEvent(party);
            const answer = await send(last);
            if (expected > `${YEAR}-06-${day}`) {
              expect(answer.status).toBe(400);
              expect(visibleText(answer.body)).toContain('cannot be after the day of the start');
              expect(await app.readEvent(party)).toEqual(stored);
              continue;
            }
            expect(answer.status).toBe(303);
            const first = await app.readEvent(party);
            expect(first.rsvpDate).toBe(expected);
            // Once more, also at the same moment, it changes nothing.
            const twice = await Promise.all([send(last), send(last)]);
            expect(twice.map(({ status }) => status)).toEqual([303, 303]);
            expect(await app.readEvent(party)).toEqual(first);
          }
        }
      );
    });

    test('still follows after a problem and after a conflict', async () => {
      const { party, send, form } = await withDeadline('published', `${YEAR}-06-05`);
      const moved = { ...form, start_date: `${YEAR}-06-12` };
      const wrong = await send({ ...moved, title: '' });
      expect(wrong.status).toBe(400);
      expect(wrong.body).toContain(`name="moving_deadline" value="${YEAR}-06-05"`);
      expect((await save(party, { title: 'Fest' })).status).toBe(303);
      const late = await send(moved);
      expect(late.status).toBe(409);
      // The page shows what would be stored: the day that the deadline has moved to.
      expect(late.body).toMatch(new RegExp(`name="rsvp_date"[^>]*value="${YEAR}-06-12"`));
      expect(late.body).toContain(`name="moving_deadline" value="${YEAR}-06-12"`);
      const { event_state = '' } = await app.statesOf(party.address);
      const next = { ...moved, event_state, rsvp_date: `${YEAR}-06-12` };
      const again = { ...next, start_date: `${YEAR}-06-10`, moving_deadline: `${YEAR}-06-12` };
      expect((await send(again)).status).toBe(303);
      expect((await app.readEvent(party)).rsvpDate).toBe(`${YEAR}-06-10`);
    });

    test('that has gone there and back is not moved by the first form once more', async () => {
      const { party, send, form } = await withDeadline('published', `${YEAR}-06-05`);
      const moved = { ...form, start_date: `${YEAR}-06-12` };
      expect((await send(moved)).status).toBe(303);
      expect((await save(party, { start_date: `${YEAR}-06-05` })).status).toBe(303);
      const back = await app.readEvent(party);
      expect((await send(moved)).status).toBe(409);
      expect(await app.readEvent(party)).toEqual(back);
    });

    test('that the host sets earlier counts, also after it has moved with the start', async () => {
      const party = await june(`${YEAR}-06-05`);
      expect((await save(party, { start_date: `${YEAR}-06-12` })).status).toBe(303);
      expect((await save(party, { rsvp_date: `${YEAR}-06-05` })).status).toBe(303);
      expect(await read(party)).toEqual({ rsvpDate: `${YEAR}-06-05`, ends: false });
    });
  });

  test('after a conflict, the page is about the state that it compares with', async () => {
    const party = await invite();
    const opened = {
      ...formOf(await app.readEvent(party)),
      ...(await app.statesOf(party.address))
    };
    expect((await save(party, { title: 'Garden party' })).status).toBe(303);
    // What the scripts of the page get: only the result, without reading the event once more.
    const { body } = await app.postAsScript(
      `${party.address}/host/edit`,
      { ...opened, title: 'Barbecue' },
      party.cookie
    );
    expect(body).toContain('Garden party');
    expect(body).toContain((await app.statesOf(party.address)).event_state);
  });

  test('the form of a cancelled event promises only what is still possible', async () => {
    const party = await invite();
    expect((await cancel(party)).status).toBe(303);
    const read = async () => [
      await textOf(`${party.address}/host/edit`, party.cookie),
      visibleText((await save(party, { title: 'Barbecue', ...at(21) })).body)
    ];
    for (const text of await read()) expect(text).toContain('Take back the cancellation first');
    await app.set(party, { startsAt: new Date(inDays(-0.1).setSeconds(0, 0)) });
    for (const text of await read()) {
      expect(text).not.toContain('Take back the cancellation');
      expect(text).toContain('The event is cancelled, and its start has passed.');
    }
  });

  test('the text to send asks for a confirmation as long as one is missing', async () => {
    const party = await invite({ locationName: 'Barn' });
    const guest = await app.respond(party.address, { name: 'Ada' });
    const message = async () => {
      const { body } = await app.get(`${party.address}/host`, party.cookie);
      return /(?:New date|Changed|Taking place after all): [^<]*/.exec(body)?.[0] ?? '';
    };
    await move(party, 21);
    expect((await save(party, { location: 'Cellar' })).status).toBe(303);
    expect(await message()).toMatch(/^Changed: Party\nNew date: .*\n.*\nDoes it still suit you\?/);
    expect((await app.confirm(guest)).status).toBe(303);
    expect(await message()).toMatch(/^Changed: Party\n.*\nThe invitation says what is new:/);

    expect((await cancel(party)).status).toBe(303);
    expect((await takeBack(party)).status).toBe(303);
    expect((await save(party, { location: 'Garden' })).status).toBe(303);
    expect(await message()).toMatch(/^Changed: Party\n(?:.*\n)+Are you coming\?/);
    // Whoever does not come has nothing to confirm.
    expect((await app.change(guest, { status: 'no' })).status).toBe(303);
    expect(await message()).toContain('The invitation says what is new:');
  });

  test('two devices never overwrite each other unnoticed', async () => {
    const party = await invite({ description: 'Bring cake' });
    const opened = {
      ...formOf(await app.readEvent(party)),
      ...(await app.statesOf(party.address)),
      description: 'Bring cake'
    };
    const send = (fields: Fields) =>
      app.post(`${party.address}/host/edit`, { ...opened, ...fields }, party.cookie);
    expect((await send({ title: 'Garden party', location: 'Barn' })).status).toBe(303);
    const first = await app.readEvent(party);

    const late = await send({ title: 'Barbecue', description: 'Bring <b>salad</b>' });
    expect(late.status).toBe(409);
    expect(await app.readEvent(party)).toEqual(first);
    const text = visibleText(late.body);
    expect(text).toContain('The event has changed since you opened this page');
    for (const value of ['Garden party', 'Barbecue', 'Barn', 'Bring cake']) {
      expect(text).toContain(value);
    }
    expect(late.body).toContain('value="Barbecue"');
    expect(late.body).toContain('Bring &lt;b>salad&lt;/b>');
    expect(late.body).not.toContain('<b>salad');
    // Whoever has seen it decides.
    const { event_state = '' } = await app.statesOf(party.address);
    expect(late.body).toContain(`name="event_state" value="${event_state}"`);
    expect((await send({ title: 'Barbecue', event_state })).status).toBe(303);
    expect((await app.readEvent(party)).title).toBe('Barbecue');

    for (const state of ['', '<b>', 'x'.repeat(22)]) {
      expect((await send({ title: 'Other', event_state: state })).status).toBe(409);
    }
    expect((await app.readEvent(party)).title).toBe('Barbecue');
  });

  test('of many changes at the same moment, one is stored, and the same form twice is fine', async () => {
    const party = await invite();
    const opened = {
      ...formOf(await app.readEvent(party)),
      ...(await app.statesOf(party.address))
    };
    const send = (title: string) =>
      app.post(`${party.address}/host/edit`, { ...opened, title }, party.cookie);
    const answers = await Promise.all(['One', 'Two', 'Three', 'Four'].map(send));
    expect(answers.map(({ status }) => status).sort()).toEqual([303, 409, 409, 409]);
    const other = await invite();
    const same = { ...formOf(await app.readEvent(other)), ...(await app.statesOf(other.address)) };
    const double = [1, 2].map(() =>
      app.post(`${other.address}/host/edit`, { ...same, ...at(21) }, other.cookie)
    );
    expect((await Promise.all(double)).map(({ status }) => status)).toEqual([303, 303]);
  });

  test('forms count the version in calendars once, also when they arrive twice', async () => {
    const party = await invite();
    const guest = await app.respond(party.address);
    const sequence = async () => (await app.readEvent(party)).calendarSequence;
    const twice = async (send: () => Promise<{ status: number | undefined }>, expected: number) => {
      const answers = await Promise.all([send(), send()]);
      expect(answers.map(({ status }) => status)).toEqual([303, 303]);
      expect((await send()).status).toBe(303);
      expect(await sequence()).toBe(expected);
    };
    /** The same form each time, as it was opened before the change. */
    const form = async (fields: Fields) => {
      const opened = {
        ...formOf(await app.readEvent(party)),
        ...(await app.statesOf(party.address)),
        ...fields
      };
      return () => app.post(`${party.address}/host/edit`, opened, party.cookie);
    };
    await twice(await form(at(21)), 1);
    await twice(await form({ location: 'Barn' }), 2);
    await twice(await form({ title: 'Summer', max_companions: '1' }), 2);
    await twice(await form({}), 2);
    await twice(() => cancel(party), 3);
    await twice(() => takeBack(party), 4);
    // Nothing that a guest does, and nothing that the app refuses.
    await app.confirm(guest);
    await app.change(guest, { status: 'maybe' });
    expect((await save(party, { ...at(22), title: '' })).status).toBe(400);
    expect((await save(party, { ...at(22), event_state: 'x' })).status).toBe(409);
    expect(await sequence()).toBe(4);
  });

  test('what was before is kept once, and goes with the event', async () => {
    const party = await invite({ locationName: 'First barn', address: 'First lane 1' });
    expect((await save(party, { location: 'Second barn', address: 'Second lane 2' })).status).toBe(
      303
    );
    expect((await save(party, { location: 'Third barn', address: 'Third lane 3' })).status).toBe(
      303
    );
    const { previousDetails } = await app.readEvent(party);
    expect(previousDetails).toMatchObject({
      locationName: 'Second barn',
      address: 'Second lane 2'
    });
    const text = await textOf(party.address);
    expect(text).toContain('Second barn');
    expect(text).not.toContain('First');
    expect(
      (await app.post(`${party.address}/host/delete`, { confirmed: 'on' }, party.cookie)).status
    ).toBe(303);
    expect(
      await app.query("select 1 from event where previous_details::text like '%barn%'")
    ).toEqual([]);
  });
});

describe('with a smaller RETENTION_DAYS than before', () => {
  const app = useParty(19, () => ({ RETENTION_DAYS: '5' }));

  test('cancelling and taking it back leave the date of deletion as it was', async () => {
    // The party was created with 30 days.
    const party = await app.invite();
    const guest = await app.respond(party.address);
    const { deleteAfter, startsAt } = await app.readEvent(party);
    expect(deleteAfter.getTime() - startsAt.getTime()).toBe(30 * DAY);
    for (const action of ['cancel', 'reinstate']) {
      const path = `${party.address}/host/cancel?/${action}`;
      expect((await app.post(path, {}, party.cookie)).status).toBe(303);
      expect((await app.readEvent(party)).deleteAfter).toEqual(deleteAfter);
    }
    expect(await app.read(guest)).toBeDefined();
  });
});
