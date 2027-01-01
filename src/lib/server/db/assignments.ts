import { and, asc, count, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { may } from '#lib/event-rules.ts';
import { stateOfPeople } from '../expected-state.ts';
import { createMatcher, type Suggestion } from '../matching.ts';
import { isPublicId } from './events.ts';
import { listExpected, type StoredHousehold } from './expected.ts';
import { findGuest, readGuests } from './guests.ts';
import { lockHosted, type Right } from './host-links.ts';
import { atOneMoment } from './one-moment.ts';
import { companion, response } from './schema.ts';

// To whom on the list of the host each response belongs. Whoever reads has checked the right to it
// with `requireHost`. Whatever changes something checks it again, under the lock of the event.
//
// Suggestions are never stored, and a guest who responds never causes one: only the pages and forms
// of the host use this file.

/** What the host has said about a response: a household, or that it belongs to nobody on the list. */
export const NOBODY = 'none';
/** The ID of a household, `NOBODY`, or an empty text as long as the host has said nothing. */
export type Decision = string;

const decisionOf = (it: { householdId: string | null; notOnList: boolean }): Decision =>
  it.notOnList ? NOBODY : (it.householdId ?? '');

/** Responses that the host has said nothing about. */
const isUndecided = (eventId: string) =>
  and(
    ...[eq(response.eventId, eventId), isNull(response.householdId), eq(response.notOnList, false)]
  );

/** Suggests households for all responses without one. */
async function suggest(tx: NodePgDatabase, eventId: string, households: StoredHousehold[]) {
  const suggestions = new Map<string, Suggestion>();
  if (households.length === 0) return suggestions;
  const rows = await tx
    .select({
      ...{ id: response.id, guestName: response.guestName },
      companions: sql<string[]>`coalesce(
        array_agg(${companion.name}) filter (where ${companion.name} is not null), '{}')`
    })
    .from(response)
    .leftJoin(companion, eq(companion.responseId, response.id))
    .where(isUndecided(eventId))
    .groupBy(response.id)
    .orderBy(asc(response.createdAt), asc(response.id));
  const match = createMatcher(households);
  for (const { id, guestName, companions } of rows) {
    const suggestion = match({ own: guestName, companions });
    if (suggestion) suggestions.set(id, suggestion);
  }
  return suggestions;
}

/** How many responses each household has, and how many of them count people. */
async function countOfHouseholds(tx: NodePgDatabase, eventId: string) {
  const rows = await tx
    .select({
      id: response.householdId,
      all: count(),
      counted: sql<number>`(count(*) filter (where ${response.status} <> 'no'))::int`
    })
    .from(response)
    .where(and(eq(response.eventId, eventId), isNotNull(response.householdId)))
    .groupBy(response.householdId);
  return new Map(rows.map(({ id, ...counts }) => [id, counts]));
}

export interface ListOfHost {
  households: Map<string, StoredHousehold>;
  suggestions: Map<string, Suggestion>;
}

const byId = (households: StoredHousehold[]) => new Map(households.map((it) => [it.id, it]));

/**
 * One page of the responses as `readGuests` returns it, with the list of expected guests.
 * `repeated` contains the households with several responses that count people.
 */
export const readGuestsWithList = (
  db: NodePgDatabase,
  eventId: string,
  part: Parameters<typeof readGuests>[2]
) =>
  atOneMoment(db, async (tx) => {
    const households = await listExpected(tx, eventId);
    const counts = await countOfHouseholds(tx, eventId);
    return {
      ...(await readGuests(tx, eventId, part)),
      list: {
        households: byId(households),
        suggestions: await suggest(tx, eventId, households)
      } satisfies ListOfHost,
      repeated: households.filter(({ id }) => (counts.get(id)?.counted ?? 0) > 1)
    };
  });

/** One response with everything that helps to find its household. Undefined when it is gone. */
export const readUnassigned = (db: NodePgDatabase, eventId: string, id: string) =>
  atOneMoment(db, async (tx) => {
    const guest = await findGuest(tx, eventId, id);
    const [stored] = await tx
      .select({ householdId: response.householdId, notOnList: response.notOnList })
      .from(response)
      .where(and(eq(response.eventId, eventId), eq(response.id, id)));
    if (!guest || !stored) return undefined;
    const households = await listExpected(tx, eventId);
    const counts = await countOfHouseholds(tx, eventId);
    const companions = [...guest.adultNames, ...guest.childNames];
    return {
      guest,
      decision: decisionOf(stored),
      households: households.map((it) => ({ ...it, responses: counts.get(it.id)?.all ?? 0 })),
      suggestion: decisionOf(stored)
        ? undefined
        : createMatcher(households)({ own: guest.guestName, companions })
    };
  });

/** The households without any response. */
export const listOpen = (db: NodePgDatabase, eventId: string) =>
  atOneMoment(db, async (tx) => {
    const counts = await countOfHouseholds(tx, eventId);
    return (await listExpected(tx, eventId)).filter(({ id }) => !counts.has(id));
  });

/** All responses whose household is certain, in the order of the list. */
export const listCertain = (db: NodePgDatabase, eventId: string) =>
  atOneMoment(db, async (tx) => {
    const households = await listExpected(tx, eventId);
    const suggestions = await suggest(tx, eventId, households);
    const names = await tx
      .select({ id: response.id, guestName: response.guestName })
      .from(response)
      .where(isUndecided(eventId));
    const nameOf = new Map(names.map(({ id, guestName }) => [id, guestName]));
    const certain = [...suggestions].filter(([, { level }]) => level === 'certain');
    return households.flatMap((household) =>
      certain
        .filter(([, it]) => it.households[0] === household.id)
        .map(([id]) => ({ id, guestName: nameOf.get(id) ?? '', household }))
    );
  });

type Allowed = Omit<Right, 'retentionDays'>;

/** Guests must not notice it, so the response itself does not count as changed. */
const unchanged = { updatedAt: sql`${response.updatedAt}` };

/**
 * Stores what the host says about a response of this event, whatever the state of the event. `to` is
 * a household as the host has seen it, `NOBODY`, or undefined to take back what was said before.
 *
 * `seen` is what the form was opened for. `outdated` when somebody has decided something else since.
 * Not when it is the same, because that is the same form once more. `altered` when the household is
 * gone or contains other people now, `gone` when this event has no such response, undefined without
 * the right to it.
 */
export async function assignResponse(
  db: NodePgDatabase,
  { publicId, token }: Allowed,
  id: string,
  to: { id: string; state: string } | typeof NOBODY | undefined,
  seen: Decision | undefined
): Promise<'assigned' | 'outdated' | 'altered' | 'gone' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found || !may('assign', found.phase)) return undefined;
    const eventId = found.event.id;
    const own = and(eq(response.eventId, eventId), eq(response.id, id));
    // The guest can delete the own response without the lock of the event.
    const [stored] = await tx
      .select({ householdId: response.householdId, notOnList: response.notOnList })
      .from(response)
      .where(own)
      .for('update');
    if (!stored) return 'gone';
    const wanted = to === undefined ? '' : to === NOBODY ? NOBODY : to.id;
    const current = decisionOf(stored);
    if (current === wanted) return 'assigned';
    if (current !== seen) return 'outdated';
    if (to !== undefined) {
      const households = await listExpected(tx, eventId);
      const isThere =
        to === NOBODY
          ? households.length > 0
          : households.some((it) => it.id === to.id && stateOfPeople(it.people) === to.state);
      if (!isThere) return 'altered';
    }
    const isNobody = to === NOBODY;
    await tx
      .update(response)
      .set({ ...unchanged, householdId: isNobody ? null : (to?.id ?? null), notOnList: isNobody })
      .where(own);
    return 'assigned';
  });
}

export interface Pair {
  response: string;
  household: string;
}

/**
 * Assigns the responses whose household was certain when the host saw them, and still is. What is
 * certain is calculated anew under the lock. So everything that has changed since stays as it is, and
 * a response that has arrived since, too. Returns whether all of the pairs are stored now, and
 * undefined without the right to it.
 */
export async function confirmCertain(
  db: NodePgDatabase,
  { publicId, token }: Allowed,
  pairs: Pair[]
): Promise<'all' | 'some' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found || !may('assign', found.phase)) return undefined;
    const eventId = found.event.id;
    const suggestions = await suggest(tx, eventId, await listExpected(tx, eventId));
    const valid = pairs.filter((pair) => {
      const suggestion = suggestions.get(pair.response);
      return suggestion?.level === 'certain' && suggestion.households[0] === pair.household;
    });
    if (valid.length > 0) {
      await tx
        .update(response)
        .set({ ...unchanged, householdId: sql`pair.household` })
        .from(
          sql`unnest(${sql.param(valid.map((it) => it.response))}::uuid[],
            ${sql.param(valid.map((it) => it.household))}::uuid[]) as pair (response, household)`
        )
        .where(and(isUndecided(eventId), sql`${response.id} = pair.response`));
    }
    const stored = await tx
      .select({ id: response.id, householdId: response.householdId })
      .from(response)
      .where(eq(response.eventId, eventId));
    const householdOf = new Map(stored.map((it) => [it.id, it.householdId]));
    const isDone = pairs.every((pair) => householdOf.get(pair.response) === pair.household);
    return isDone ? 'all' : 'some';
  });
}
