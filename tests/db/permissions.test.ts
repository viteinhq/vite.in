import { describe, expect, test } from 'vitest';
import type { event } from '#lib/server/db/schema.ts';
import { newToken } from '#lib/server/token.ts';
import { assignmentsOf } from '../assignments.ts';
import { copiesOf } from '../copies.ts';
import { expectedOf } from '../expected.ts';
import { missingOf } from '../missing.ts';
import { inDays, useParty, type Guest, type Party } from '../party.ts';
import { POSTGRES_VERSIONS } from './postgres.ts';

// The table of specification 1.7, who may do what and when, with the list of package 2.1, the
// households of package 2.2, the reminders of package 2.3 and the copies of package 2.6. Every form is sent without its page,
// and says what a page of this moment would say. So it is the state of the event alone that decides.

type Changes = Partial<typeof event.$inferInsert>;
const HOUR = 1 / 24;
const STARTED = () => ({ startsAt: inDays(-HOUR) });
const CLOSED = () => ({ responsesClosedAt: inDays(-HOUR) });
const CANCELLED = { status: 'cancelled' } as const;

const STATES = {
  open: () => ({}),
  closed: CLOSED,
  'after the start': STARTED,
  cancelled: () => CANCELLED,
  // The cancellation comes first.
  'cancelled, after the start': () => ({ ...CANCELLED, ...STARTED() }),
  'cancelled while closed': () => ({ ...CANCELLED, ...CLOSED() })
} satisfies Record<string, () => Changes>;
type State = keyof typeof STATES;

const PIXEL = 'a'.repeat(32);

describe.each(POSTGRES_VERSIONS)('who may do what on Postgres %i', (version) => {
  const app = useParty(version);

  interface Case {
    party: Party;
    /** Has said yes, with one companion. */
    guest: Guest;
  }
  /** What a form changes. It is stored, or everything stays as it was. */
  interface Action {
    send: (it: Case) => Promise<{ status: number | undefined }>;
    isDone: (it: Case) => Promise<boolean>;
  }
  const expected = expectedOf(app);
  const assignments = assignmentsOf(app);
  const missing = missingOf(app);
  const copies = copiesOf(app);
  /** The token of the form that copies an event, one for each. */
  const forms = new Map<string, string>();
  const formFor = ({ id }: Party) => {
    const token = forms.get(id) ?? newToken();
    forms.set(id, token);
    return token;
  };
  const rows = async (text: string, values: unknown[]) => (await app.query(text, values)).length;
  const isUnconfirmed = async ({ guest }: Case) =>
    (await rows(
      `select 1 from response join event on event.id = event_id
       where response.id = $1 and confirmed_at <= rescheduled_at`,
      [guest.id]
    )) === 1;
  const ACTIONS = {
    'a guest responds': {
      send: ({ party }) => app.respond(party.address, { name: 'Bob' }),
      isDone: async ({ party }) =>
        (await rows('select 1 from response where event_id = $1', [party.id])) === 2
    },
    'a guest changes the response': {
      send: ({ guest }) => app.change(guest, { companion_adults: '1', note: 'Cake' }),
      isDone: async ({ guest }) => (await app.read(guest))?.note === 'Cake'
    },
    'a guest declines': {
      send: ({ guest }) => app.change(guest, { status: 'no' }),
      isDone: async ({ guest }) => (await app.read(guest))?.status === 'no'
    },
    'a guest changes to maybe': {
      send: ({ guest }) => app.change(guest, { status: 'maybe', companion_adults: '1' }),
      isDone: async ({ guest }) => (await app.read(guest))?.status === 'maybe'
    },
    'a guest brings one more': {
      send: ({ guest }) => app.change(guest, { companion_adults: '2' }),
      isDone: async ({ guest }) => (await app.read(guest))?.companionAdults === 2
    },
    'a guest confirms the date': {
      send: ({ guest }) => app.confirm(guest),
      isDone: async (it) => !(await isUnconfirmed(it))
    },
    'a guest deletes the response': {
      send: ({ guest }) =>
        app.post(`${guest.address}/reply/delete`, { id: guest.id }, guest.cookie),
      isDone: async ({ guest }) => !(await app.read(guest))
    },
    'the host adds somebody': {
      send: ({ party }) => app.enter(party),
      isDone: async ({ party }) =>
        (await rows('select 1 from response where event_id = $1 and added_by_host', [party.id])) ===
        1
    },
    'the host corrects a response': {
      send: ({ party, guest }) => app.correct(party, guest, { status: 'maybe' }),
      isDone: async ({ guest }) => (await app.read(guest))?.status === 'maybe'
    },
    'the host enters a confirmation': {
      send: ({ party, guest }) => app.vouch(party, guest),
      isDone: async (it) => !(await isUnconfirmed(it))
    },
    'the host removes a response': {
      send: ({ party, guest }) => app.takeOut(party, guest),
      isDone: async ({ guest }) => !(await app.read(guest))
    },
    'the host expects somebody': {
      send: ({ party }) => expected.paste(party, 'Rosa'),
      isDone: async ({ party }) => (await expected.list(party)).length === 2
    },
    'the host no longer expects somebody': {
      send: async ({ party }) => {
        const { id, state } = await expected.person(party, 'Emil');
        return expected.remove(party, `person=${id}`, state);
      },
      isDone: async ({ party }) => !(await expected.list(party)).includes('Emil')
    },
    'the host assigns a response': {
      send: ({ party, guest }) => assignments.assign(party, guest, 'Emil'),
      isDone: async ({ guest }) => Boolean(await assignments.decision(guest))
    },
    'the host reminds a household': {
      send: ({ party }) => missing.mark(party, 'Emil'),
      isDone: async ({ party }) => (await missing.reminders(party)).Emil !== null
    },
    'the host copies the event': {
      send: ({ party }) => copies.send(party, {}, { token: formFor(party) }),
      isDone: async ({ party }) => (await copies.find(formFor(party))) !== undefined
    },
    'the host removes the picture': {
      send: async ({ party }) => {
        const [picture] = await app.query<{ id: string }>(
          "select id from asset where event_id = $1 and kind = 'picture'",
          [party.id]
        );
        return app.post(
          `${party.address}/host/image?/remove`,
          { id: picture?.id ?? '' },
          party.cookie
        );
      },
      isDone: async ({ party }) =>
        (await rows("select 1 from asset where event_id = $1 and kind = 'picture'", [party.id])) ===
        0
    }
  } satisfies Record<string, Action>;

  const always = Object.fromEntries(Object.keys(STATES).map((state) => [state, true])) as Record<
    State,
    boolean
  >;
  const only = (...states: State[]): Record<State, boolean> =>
    Object.fromEntries(
      Object.keys(STATES).map((state) => [state, states.includes(state as State)])
    ) as Record<State, boolean>;
  const TABLE: Record<keyof typeof ACTIONS, Record<State, boolean>> = {
    'a guest responds': only('open'),
    'a guest changes the response': only('open', 'closed'),
    'a guest declines': only('open', 'closed'),
    'a guest changes to maybe': only('open'),
    'a guest brings one more': only('open'),
    'a guest confirms the date': only('open', 'closed'),
    'a guest deletes the response': always,
    'the host adds somebody': only('open', 'closed', 'after the start'),
    'the host corrects a response': only('open', 'closed', 'after the start'),
    'the host enters a confirmation': only('open', 'closed'),
    'the host removes a response': always,
    'the host expects somebody': only('open', 'closed', 'after the start'),
    'the host no longer expects somebody': always,
    'the host assigns a response': always,
    'the host reminds a household': only('open', 'closed'),
    'the host copies the event': always,
    'the host removes the picture': always
  };

  const invite = async (state: State): Promise<Case> => {
    const party = await app.invite();
    const guest = await app.respond(party.address, { companion_adults: '1' });
    await app.query(
      "insert into asset (event_id, kind, storage_key) values ($1, 'picture', $2) on conflict do nothing",
      [party.id, `${PIXEL.slice(0, 20)}${party.id.replaceAll('-', '').slice(0, 12)}`]
    );
    await expected.paste(party, 'Emil');
    // By the clock of the database, like the confirmations that are compared with it.
    await app.query('update event set rescheduled_at = clock_timestamp() where id = $1', [
      party.id
    ]);
    await app.set(party, STATES[state]());
    return { party, guest };
  };

  describe.each(Object.keys(TABLE) as (keyof typeof ACTIONS)[])('%s', (action) => {
    test.each(Object.entries(TABLE[action]) as [State, boolean][])(
      '%s: %s',
      async (state, allowed) => {
        const it = await invite(state);
        const { send, isDone } = ACTIONS[action] as Action;
        expect(await isDone(it)).toBe(false);
        const { status } = await send(it);
        expect(await isDone(it)).toBe(allowed);
        if (allowed) expect(status).toBe(303);
        else expect([400, 409]).toContain(status);
      }
    );
  });

  describe('the pages offer exactly that', () => {
    test.each(Object.keys(STATES) as State[])('%s', async (state) => {
      const { party, guest } = await invite(state);
      const table = (action: keyof typeof ACTIONS) => TABLE[action][state];
      const visit = async (path: string, cookie = '') =>
        (await app.get(`${party.address}${path}`, cookie)).body;
      const invitation = await visit('');
      const own = await visit('/reply', guest.cookie);
      const list = await visit('/host/guests', party.cookie);
      const guestList = await visit('/host/expected', party.cookie);
      const reminders = await visit('/host/missing', party.cookie);
      const hostPage = await visit('/host', party.cookie);
      const image = await visit('/host/image', party.cookie);
      const link = (path: string) => `${party.address}/host/guests/${path}`;
      const forms = {
        'a guest responds': invitation.includes('name="status"'),
        'a guest changes the response': own.includes('name="status"'),
        'a guest confirms the date': own.includes('/reply/confirm"'),
        'a guest deletes the response': own.includes('/reply/delete"'),
        'the host adds somebody': list.includes(link('new')),
        'the host corrects a response': list.includes(link(`change?id=${guest.id}`)),
        'the host enters a confirmation': list.includes(link(`confirm?id=${guest.id}`)),
        'the host removes a response': list.includes(link(`remove?id=${guest.id}`)),
        'the host expects somebody': guestList.includes('/host/expected/add"'),
        'the host no longer expects somebody': guestList.includes('/host/expected/remove?id='),
        'the host assigns a response': list.includes(link(`assign?id=${guest.id}`)),
        // While responses are closed, only for the guest who can still confirm the date.
        'the host reminds a household': reminders.includes('href="https://wa.me/?text='),
        'the host copies the event': hostPage.includes('/host/copy"'),
        'the host removes the picture': image.includes('?/remove')
      };
      expect(forms).toEqual(
        Object.fromEntries(
          Object.keys(forms).map((action) => [action, table(action as keyof typeof ACTIONS)])
        )
      );
    });
  });
});
