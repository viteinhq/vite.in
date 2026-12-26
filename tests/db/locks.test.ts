import { randomUUID } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { toLocal } from '#lib/event-time.ts';
import { newToken } from '#lib/server/token.ts';
import { inDays, useParty, type Party } from '../party.ts';
import { visibleText } from '../text.ts';
import { POSTGRES_VERSIONS } from './postgres.ts';

// What happens to a form while something else locks the event for longer than a request waits.

const BUSY = 'Others are changing the same event at this moment. Nothing was saved.';
/** Longer than one attempt waits for a lock, and shorter than all of them. */
const SHORT = 700;

describe.each(POSTGRES_VERSIONS)('an event that is locked, on Postgres %i', (version) => {
  const app = useParty(version);
  const invite = () => app.invite({ startsAt: new Date(inDays(20).setSeconds(0, 0)) });

  /** Locks an event, sends something, and frees the event some time after somebody waits for it. */
  const whileLocked = async <Result>(
    { id }: Party,
    duration: number | 'long',
    send: () => Promise<Result>
  ) => {
    const other = await app.connect();
    try {
      await other.query('begin');
      await other.query('select 1 from event where id = $1 for update', [id]);
      const answer = send();
      const waiting = async () =>
        (await app.query("select 1 from pg_stat_activity where wait_event_type = 'Lock'")).length;
      await expect.poll(waiting).toBeGreaterThan(0);
      if (duration === 'long') await answer;
      else await new Promise((resolve) => setTimeout(resolve, duration));
      await other.query('rollback');
      return await answer;
    } finally {
      await other.query('rollback');
      other.release();
    }
  };
  const move = async (party: Party) => {
    const { startsAt, timezone, silenceMeans } = await app.readEvent(party);
    const { time } = toLocal(startsAt, timezone);
    return {
      ...{ of: 'published', title: 'Party', host_name: 'Kim', locale: 'en-GB' },
      ...{ start_date: toLocal(inDays(21), timezone).date, start_time: time },
      ...{ time_zone: timezone, end_date: '', end_time: '', location: '', address: '' },
      ...{ allow_maybe: 'on', max_companions: '3', rsvp_date: '', moving_deadline: '' },
      ...{ silence_means: silenceMeans, ...(await app.statesOf(party.address)) }
    };
  };
  const save = (party: Party, form: Record<string, string>) =>
    app.post(`${party.address}/host/edit`, form, party.cookie);

  test('for a short time: the same form twice at once succeeds and counts once', async () => {
    const party = await invite();
    const form = await move(party);
    const answers = await whileLocked(party, SHORT, () =>
      Promise.all([save(party, form), save(party, form)])
    );
    expect(answers.map(({ status }) => status)).toEqual([303, 303]);
    expect((await app.readEvent(party)).calendarSequence).toBe(1);
  });

  test('for a short time: guests and hosts are stored once', async () => {
    const party = await invite();
    const token = newToken();
    const key = randomUUID();
    const answers = await whileLocked(party, SHORT, () =>
      Promise.all([
        app.respond(party.address, { name: 'Ada' }, token).then(({ answer }) => answer),
        app.enter(party, { name: 'Rosa' }, { key })
      ])
    );
    expect(answers.map(({ status }) => status)).toEqual([303, 303]);
    const names = 'select guest_name as name from response where event_id = $1 order by 1';
    expect(await app.query(names, [party.id])).toEqual([{ name: 'Ada' }, { name: 'Rosa' }]);
  });

  test('for long: the answer explains it, and nothing is stored', async () => {
    const party = await invite();
    const guest = await app.respond(party.address);
    const before = await app.readEvent(party);
    const form = await move(party);
    const answers = await whileLocked(party, 'long', () =>
      Promise.all([
        save(party, form),
        app.respond(party.address, { name: 'Ada' }).then(({ answer }) => answer),
        app.change(guest, { name: 'Bob' }),
        app.post(`${party.address}/host/delete`, {}, party.cookie)
      ])
    );
    for (const { status, body } of answers) {
      expect(status).toBe(503);
      expect(visibleText(body)).toContain(BUSY);
    }
    expect(await app.readEvent(party)).toEqual(before);
    expect(await app.query('select 1 from response where event_id = $1', [party.id])).toHaveLength(
      1
    );
    // The same form is fine afterwards.
    expect((await save(party, form)).status).toBe(303);
  });
});
