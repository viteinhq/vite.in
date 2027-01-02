import { createHash, randomUUID } from 'node:crypto';
import { and, asc, count, eq, gt, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import {
  MAX_EXPECTED,
  MAX_HOUSEHOLDS,
  MAX_PEOPLE,
  type Household,
  type ListSize,
  type Person,
  type StoredPerson
} from '#lib/expected.ts';
import { may, type Action, type Phase } from '#lib/event-rules.ts';
import { stateOfPeople } from '../expected-state.ts';
import { checkRoom, type LineWithProblem, type ReadHousehold } from '../expected-text.ts';
import { isPublicId, updateEvent, type Event } from './events.ts';
import { findHostedEvent, lockHosted, type Right } from './host-links.ts';
import { atOneMoment } from './one-moment.ts';
import { endPersonalLinks } from './personal-links.ts';
import { household, invitee, response } from './schema.ts';

// Whom a host expects. Whoever reads has checked the right to it with `requireHost`. Whatever
// changes something checks it again, under the lock of the event.
//
// A form says what the household contained when it was opened. This compares contents and not
// `updated_at`, because two changes can happen at the same moment.

export interface StoredHousehold extends Household {
  position: number;
  createdAt: Date;
  entryKey: string | null;
  /** When the host has last noted a reminder. */
  remindedAt: Date | null;
}

/** All households of an event with their people, both in their order. */
export async function listExpected(
  db: NodePgDatabase,
  eventId: string
): Promise<StoredHousehold[]> {
  const rows = await db
    .select({
      id: household.id,
      position: household.position,
      createdAt: household.createdAt,
      entryKey: household.entryKey,
      remindedAt: household.remindedAt,
      person: { id: invitee.id, name: invitee.name, isChild: invitee.isChild }
    })
    .from(household)
    .innerJoin(invitee, eq(invitee.householdId, household.id))
    .where(eq(household.eventId, eventId))
    .orderBy(asc(household.position), asc(household.id), asc(invitee.position));
  const households = new Map<string, StoredHousehold>();
  for (const { person, ...row } of rows) {
    const found = households.get(row.id);
    if (found) found.people.push(person);
    else households.set(row.id, { ...row, people: [person] });
  }
  return [...households.values()];
}

/** How many people the host expects. */
export async function countExpected(db: NodePgDatabase, eventId: string): Promise<number> {
  const [found] = await db
    .select({ people: count() })
    .from(invitee)
    .innerJoin(household, eq(household.id, invitee.householdId))
    .where(eq(household.eventId, eventId));
  return found?.people ?? 0;
}

/** Whether the host has assigned a response to this household. */
export const hasResponses = async (db: NodePgDatabase, eventId: string, id: string) =>
  (await db.$count(response, and(eq(response.eventId, eventId), eq(response.householdId, id)))) > 0;

/** The same for a file. Undefined when the host may not manage the event any more. */
export const readExpected = (
  db: NodePgDatabase,
  { publicId, token }: Omit<Right, 'retentionDays'>
) =>
  atOneMoment(db, async (tx) => {
    const hosted = await findHostedEvent(tx, publicId, token);
    return hosted && listExpected(tx, hosted.id);
  });

export const sizeOf = (households: Household[]): ListSize => ({
  households: households.length,
  people: households.reduce((sum, { people }) => sum + people.length, 0)
});

interface Locked {
  tx: NodePgDatabase;
  eventId: string;
  phase: Phase;
  households: StoredHousehold[];
}
export interface Outcome<Result> {
  /** `closed` when the state of the event does not allow it. */
  result: Result | 'closed';
  /** Set for a draft that has got more time. */
  draft?: Event;
}

/**
 * Changes the list of an event. No other form does at the same time. A draft gets more time, as with
 * every change. Any other event stays untouched: its file for calendars says when it was last saved,
 * and guests must not notice anything about this list. Undefined without the right to it.
 */
export async function changeList<Result extends string>(
  db: NodePgDatabase,
  { publicId, token, retentionDays }: Right,
  action: Action,
  act: (locked: Locked) => Promise<Result | 'written'>,
  /** What the caller hears when something was written. */
  written: NoInfer<Result>
): Promise<Outcome<Result> | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found) return undefined;
    if (!may(action, found.phase)) return { result: 'closed' };
    const eventId = found.event.id;
    const households = await listExpected(tx, eventId);
    const result = await act({ tx, eventId, phase: found.phase, households });
    if (result !== 'written') return { result: result };
    const isDraft = found.event.status === 'draft';
    const draft = isDraft ? await updateEvent(tx, eventId, {}, retentionDays) : undefined;
    return { result: written, draft };
  });
}

const KEY_LENGTH = 24;
/** The part of a key that comes from the form. */
const formOf = (key: string) => key.slice(0, KEY_LENGTH);
/** A key that belongs to the form and to what it says, so that the same form twice has the same. */
function keyFor(key: string, added: Person[][]): string {
  const content = JSON.stringify(added.map((people) => people.map((it) => [it.name, it.isChild])));
  return formOf(key) + createHash('sha256').update(content).digest('hex').slice(0, 12);
}

/**
 * The ID of somebody whom a form adds. The same form always gives the same one, so the person is
 * recognized in whatever household they are now. Like every ID, it gives no right to anything.
 */
function personIdFor(eventId: string, entryKey: string, index: number): string {
  const hash = createHash('sha256').update(JSON.stringify([eventId, entryKey, index]));
  return hash
    .digest('hex')
    .slice(0, 32)
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

/**
 * Adds households behind the others. `key` belongs to the form: when it arrives again, nothing is
 * added, as long as one of its households or people is still there. `different` if it says something
 * else now, which its households tell. `full` when there is no room for all of them. Then none is
 * added, and `problem` names the first line without room, as it was under the lock.
 */
export async function addHouseholds(
  db: NodePgDatabase,
  right: Right,
  key: string,
  added: ReadHousehold[]
) {
  let problem: LineWithProblem | undefined;
  const outcome = await changeList<'added' | 'different' | 'full'>(
    ...([db, right, 'expect'] as const),
    async ({ tx, eventId, households }) => {
      const entryKey = keyFor(
        key,
        added.map(({ people }) => people)
      );
      const sent = households.find((it) => it.entryKey && formOf(it.entryKey) === formOf(key));
      if (sent) return sent.entryKey === entryKey ? 'added' : 'different';
      let count = 0;
      const last = households.at(-1)?.position ?? 0;
      const rows = added.map(({ line, people }, index) => ({
        ...{ id: randomUUID(), position: last + index + 1, entryLine: line },
        people: people.map((it) => ({ ...it, id: personIdFor(eventId, entryKey, count++) }))
      }));
      if (rows.length === 0) return 'added';
      // All of its households are gone, but perhaps somebody has moved to another one.
      const ids = new Set(rows.flatMap(({ people }) => people.map(({ id }) => id)));
      if (households.some(({ people }) => people.some(({ id }) => ids.has(id)))) return 'added';
      problem = checkRoom(added, sizeOf(households));
      if (problem) return 'full';
      await tx.insert(household).values(
        rows.map(({ id, position, entryLine }) => ({
          id,
          eventId,
          position,
          entryKey,
          entryLine
        }))
      );
      await tx.insert(invitee).values(
        rows.flatMap(({ id, people }) =>
          people.map((person, index) => ({
            ...{ id: person.id, name: person.name, isChild: person.isChild },
            ...{ householdId: id, position: index + 1 }
          }))
        )
      );
      return 'written';
    },
    'added'
  );
  return outcome && { ...outcome, problem };
}

const touch = (tx: NodePgDatabase, id: string) =>
  tx
    .update(household)
    .set({ updatedAt: sql`now()` })
    .where(eq(household.id, id));

const isCurrent = (state: string | undefined, { people }: Household) =>
  state === stateOfPeople(people);
const isSamePerson = (a: Person, b: Person) => a.name === b.name && a.isChild === b.isChild;

/** Finds the household with this person. */
const homeOf = (households: StoredHousehold[], personId: string) =>
  households.find(({ people }) => people.some(({ id }) => id === personId));

/** Gives names and ages to all people of a household. */
export const changePeople = (
  db: NodePgDatabase,
  right: Right,
  id: string,
  state: string | undefined,
  people: StoredPerson[]
) =>
  changeList<'changed' | 'outdated' | 'gone'>(
    ...([db, right, 'expect'] as const),
    async ({ tx, households }) => {
      const stored = households.find((it) => it.id === id);
      if (!stored) return 'gone';
      const next = new Map(people.map((person) => [person.id, person]));
      const changed = stored.people.flatMap((person) => {
        const wanted = next.get(person.id);
        return wanted && isSamePerson(wanted, person) ? [] : [wanted];
      });
      const known = changed.filter((person) => person !== undefined);
      // Otherwise the form is about people who have joined, or left, since it was opened.
      const isComplete = next.size === stored.people.length && known.length === changed.length;
      if (isComplete && changed.length === 0) return 'changed';
      if (!isComplete || !isCurrent(state, stored)) return 'outdated';
      for (const { id, name, isChild } of known) {
        await tx.update(invitee).set({ name, isChild }).where(eq(invitee.id, id));
      }
      await touch(tx, id);
      return 'written';
    },
    'changed'
  );

/** Adds somebody at the end of a household. */
export const addPerson = (
  db: NodePgDatabase,
  right: Right,
  id: string,
  state: string | undefined,
  { name, isChild }: Person
) =>
  changeList<'changed' | 'outdated' | 'gone' | 'crowded' | 'full'>(
    ...([db, right, 'expect'] as const),
    async ({ tx, households }) => {
      const stored = households.find((it) => it.id === id);
      if (!stored) return 'gone';
      const last = stored.people.at(-1);
      // The same form once more.
      if (
        last &&
        isSamePerson(last, { name, isChild }) &&
        state === stateOfPeople(stored.people.slice(0, -1))
      ) {
        return 'changed';
      }
      if (!isCurrent(state, stored)) return 'outdated';
      if (stored.people.length >= MAX_PEOPLE) return 'crowded';
      if (sizeOf(households).people >= MAX_EXPECTED) return 'full';
      const position = stored.people.length + 1;
      await tx.insert(invitee).values({ householdId: id, name, isChild, position });
      await touch(tx, id);
      return 'written';
    },
    'changed'
  );

/** Puts people into a household, in this order from this position on. One after the other. */
async function place(
  tx: NodePgDatabase,
  householdId: string,
  people: StoredPerson[],
  from: number
) {
  for (const [index, { id }] of people.entries()) {
    await tx
      .update(invitee)
      .set({ householdId, position: from + index })
      .where(eq(invitee.id, id));
  }
}

/** Closes the gap that somebody has left. */
async function leave(tx: NodePgDatabase, { id, people }: StoredHousehold, personId: string) {
  await place(
    ...([tx, id] as const),
    people.filter((person) => person.id !== personId),
    1
  );
  await touch(tx, id);
}

/** Nobody but the host notices this, so the response itself does not count as changed. */
const moveResponses = (tx: NodePgDatabase, eventId: string, from: string, to: string) =>
  tx
    .update(response)
    .set({ householdId: to, updatedAt: sql`${response.updatedAt}` })
    .where(and(eq(response.eventId, eventId), eq(response.householdId, from)));

/**
 * Makes one household of two. The older one stays at its place and takes in the people of the other.
 * `crowded` when they are too many together. Responses move along, and the later reminder counts. The
 * personal links of both are revoked, so none of them leads to people it was not made for.
 */
export const mergeHouseholds = (
  db: NodePgDatabase,
  right: Right,
  one: { id: string; state?: string },
  other: { id: string; state?: string }
) =>
  changeList<'changed' | 'outdated' | 'gone' | 'crowded'>(
    ...([db, right, 'expect'] as const),
    async ({ tx, eventId, households }) => {
      if (one.id === other.id) return 'gone';
      const find = (id: string) => households.find((it) => it.id === id);
      const [first, second] = [find(one.id), find(other.id)];
      const left = first ?? second;
      if (!left) return 'gone';
      if (!first || !second) {
        // The same form once more: what is left consists of exactly these two.
        const isDone = left.people.some((_, index) => {
          const parts = [left.people.slice(0, index), left.people.slice(index)].map(stateOfPeople);
          return [one.state, other.state].every((state) => state && parts.includes(state));
        });
        return isDone ? 'changed' : 'gone';
      }
      if (!isCurrent(one.state, first) || !isCurrent(other.state, second)) return 'outdated';
      if (first.people.length + second.people.length > MAX_PEOPLE) return 'crowded';
      const isOlder =
        first.createdAt.getTime() - second.createdAt.getTime() || first.position - second.position;
      const [kept, dissolved] = isOlder <= 0 ? [first, second] : [second, first];
      await endPersonalLinks(tx, eventId, [kept.id, dissolved.id]);
      await place(tx, kept.id, dissolved.people, kept.people.length + 1);
      await moveResponses(tx, eventId, dissolved.id, kept.id);
      await tx.delete(household).where(eq(household.id, dissolved.id));
      await touch(tx, kept.id);
      const reminders = [first, second].map(({ remindedAt }) => remindedAt?.getTime() ?? 0);
      const remindedAt = new Date(Math.max(...reminders));
      if (remindedAt.getTime() > 0) {
        await tx.update(household).set({ remindedAt }).where(eq(household.id, kept.id));
      }
      return 'written';
    },
    'changed'
  );

/**
 * Revokes the links of the household that a form names, when its person is no longer in there. Then
 * nothing else is left to do for the form: `ended` when the person is not on the list any more, and
 * `elsewhere` when they are in another household, which stays as it is.
 *
 * Undefined when the person is still in there, and when the event has no such household any more.
 */
async function endAfterwards(
  { tx, eventId, households }: Locked,
  personId: string,
  id: string | undefined
): Promise<'ended' | 'elsewhere' | undefined> {
  const named = households.find((it) => it.id === id);
  const home = homeOf(households, personId);
  if (!named || home === named) return undefined;
  await endPersonalLinks(tx, eventId, [named.id]);
  return home ? 'elsewhere' : 'ended';
}

/**
 * Gives somebody a household of their own, right behind the one they have left. Responses stay with
 * the household that they were assigned to. A reminder has reached both. Personal links still lead to
 * the household that was left, unless `ends` revokes them. `household` is the one that the form is
 * about, and no other one loses its links. For `ended` and `elsewhere`, see `endAfterwards`.
 *
 * Revoking is possible whatever the state of the event. Where splitting is not, `ends` does only
 * that, and the result is `ended_only`.
 */
export const splitPerson = (
  db: NodePgDatabase,
  right: Right,
  { person: personId, household: named }: { person: string; household: string },
  state: string | undefined,
  ends = false
) =>
  changeList<'changed' | 'ended' | 'ended_only' | 'elsewhere' | 'outdated' | 'gone' | 'full'>(
    ...([db, right, ends ? 'unlink' : 'expect'] as const),
    async (locked) => {
      const { tx, eventId, phase, households } = locked;
      if (!may('expect', phase)) {
        if (!households.some(({ id }) => id === named)) return 'gone';
        await endPersonalLinks(tx, eventId, [named]);
        return 'ended_only';
      }
      const left = ends && (await endAfterwards(locked, personId, named));
      if (left) return left;
      const stored = homeOf(households, personId);
      const person = stored?.people.find(({ id }) => id === personId);
      if (!stored || !person || (ends && stored.id !== named)) return 'gone';
      // The same form once more, or somebody else has done it.
      if (stored.people.length === 1) {
        if (!ends) return 'changed';
        // All others have left this household instead.
        await endPersonalLinks(tx, eventId, [named]);
        return 'ended';
      }
      if (!isCurrent(state, stored)) return 'outdated';
      if (households.length >= MAX_HOUSEHOLDS) return 'full';
      await tx
        .update(household)
        .set({ position: sql`${household.position} + 1` })
        .where(and(eq(household.eventId, eventId), gt(household.position, stored.position)));
      const id = randomUUID();
      const { position, remindedAt } = stored;
      await tx.insert(household).values({ id, eventId, position: position + 1, remindedAt });
      await place(tx, id, [person], 1);
      await leave(tx, stored, personId);
      if (ends) await endPersonalLinks(tx, eventId, [stored.id]);
      return 'written';
    },
    'changed'
  );

/**
 * Takes people off the list: a whole household, or one person. A household without people goes, too.
 * Its responses stay, and only lose the household. The database takes care of that.
 * `gone` when there is no such entry, also because it was removed a moment ago. Possible whatever
 * the state of the event.
 *
 * The personal links of a household go with it. When only one person leaves, they still lead to the
 * others, unless `ends` revokes them. Then the form names the household that the person was in, and no
 * other one loses its links. For `ended` and `elsewhere`, see `endAfterwards`.
 */
export const removeExpected = (
  db: NodePgDatabase,
  right: Right,
  target: { household: string } | { person: string; from?: string },
  state: string | undefined,
  ends = false
) =>
  changeList<'removed' | 'ended' | 'elsewhere' | 'outdated' | 'gone'>(
    ...([db, right, 'strike'] as const),
    async (locked) => {
      const { tx, eventId, households } = locked;
      const left =
        ends && 'person' in target && (await endAfterwards(locked, target.person, target.from));
      if (left) return left;
      const stored =
        'person' in target
          ? homeOf(households, target.person)
          : households.find(({ id }) => id === target.household);
      if (!stored) return 'gone';
      if (ends && 'person' in target && stored.id !== target.from) return 'outdated';
      if (!isCurrent(state, stored)) return 'outdated';
      if ('person' in target && stored.people.length > 1) {
        await tx.delete(invitee).where(eq(invitee.id, target.person));
        await leave(tx, stored, target.person);
        if (ends) await endPersonalLinks(tx, eventId, [stored.id]);
      } else {
        // Before the household, because the database forgets only where the responses belong.
        await endPersonalLinks(tx, eventId, [stored.id]);
        await tx.delete(household).where(eq(household.id, stored.id));
      }
      return 'written';
    },
    'removed'
  );

/**
 * Notes that the host has reminded these households of this event, now. Changes nothing else about
 * them, so a form that is open stays valid. Twice only moves the time.
 *
 * `some` when one of them is no longer on the list. `closed` when the state of the event does not
 * allow it, undefined without the right to it.
 */
export async function markReminded(
  db: NodePgDatabase,
  { publicId, token }: Omit<Right, 'retentionDays'>,
  ids: string[]
): Promise<'all' | 'some' | 'closed' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found) return undefined;
    if (!may('remind', found.phase)) return 'closed';
    const marked = await tx
      .update(household)
      .set({ remindedAt: sql`now()` })
      .where(and(eq(household.eventId, found.event.id), inArray(household.id, ids)))
      .returning({ id: household.id });
    return marked.length === new Set(ids).size ? 'all' : 'some';
  });
}
