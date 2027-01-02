import { and, asc, count, eq, exists, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { may } from '#lib/event-rules.ts';
import { stateOfPeople } from '../expected-state.ts';
import { createPlaces } from '../downloads.ts';
import { createMatcher, type Names, type Suggestion } from '../matching.ts';
import { sortOut } from '../missing.ts';
import { takeStepsInTurn } from '../turns.ts';
import { isPublicId, isUnconfirmed } from './events.ts';
import { listExpected, type StoredHousehold } from './expected.ts';
import { findGuest, readGuests } from './guests.ts';
import { findHostedEvent, lockHosted, type Right } from './host-links.ts';
import { atOneMoment } from './one-moment.ts';
import { responseFields } from './responses.ts';
import { companion, event, household, response } from './schema.ts';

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

interface NamesOfResponse extends Names {
  id: string;
}

/** The names of all responses without a household, or of those with these IDs. */
async function readNames(
  tx: NodePgDatabase,
  eventId: string,
  ids?: string[]
): Promise<NamesOfResponse[]> {
  return tx
    .select({
      ...{ id: response.id, own: response.guestName },
      companions: sql<string[]>`coalesce(
        array_agg(${companion.name} order by ${companion.name})
          filter (where ${companion.name} is not null), '{}')`
    })
    .from(response)
    .leftJoin(companion, eq(companion.responseId, response.id))
    .where(and(isUndecided(eventId), ids && inArray(response.id, ids)))
    .groupBy(response.id)
    .orderBy(asc(response.createdAt), asc(response.id));
}

/**
 * Whether there is anything to compare: a household, and a response without one. Costs far less than
 * to read all of them.
 */
async function canCompare(tx: NodePgDatabase, eventId: string, ids?: string[]): Promise<boolean> {
  const [found] = await tx
    .select({ id: response.id })
    .from(response)
    .where(
      and(
        ...[isUndecided(eventId), ids && inArray(response.id, ids)],
        exists(
          tx.select({ id: household.id }).from(household).where(eq(household.eventId, eventId))
        )
      )
    )
    .limit(1);
  return found !== undefined;
}

/** How many responses are compared before others have their turn. */
const AT_ONCE = 10;
/** Compares for one event at a time, and alternates between events. */
const inSteps = takeStepsInTurn();
/**
 * How many requests may compare or wait for it, in this process. Each of them keeps its names in
 * memory. A host with several tabs needs fewer.
 */
const takePlace = createPlaces({ all: 36, each: 12 });

/** All places are taken. The same request can succeed a moment later. */
export class TooManyComparisons extends Error {}

/**
 * Suggests households for these responses. This is work for the processor alone. So it happens
 * outside of transactions and locks, and lets other requests in between. Whoever calls it has a
 * place.
 */
const suggest = (eventId: string, households: StoredHousehold[], responses: NamesOfResponse[]) =>
  inSteps(eventId, async (step) => {
    const suggestions = new Map<string, Suggestion>();
    if (households.length === 0 || responses.length === 0) return suggestions;
    const match = await step(() => createMatcher(households));
    for (let start = 0; start < responses.length; start += AT_ONCE) {
      await step(() => {
        for (const names of responses.slice(start, start + AT_ONCE)) {
          const { suggestion } = match(names);
          if (suggestion) suggestions.set(names.id, suggestion);
        }
      });
    }
    return suggestions;
  });

/** Reads the names to compare, for these responses or for all. */
type ReadToCompare = (
  tx: NodePgDatabase,
  eventId: string,
  ids?: string[]
) => Promise<NamesOfResponse[]>;

/**
 * For work that may compare names. Calls to `read` stand at its beginning, because whoever finds no
 * place should not have read anything large. The place is free again however the work ends.
 */
async function withPlace<Result>(work: (read: ReadToCompare) => Promise<Result>): Promise<Result> {
  let giveBack: (() => void) | undefined;
  try {
    return await work(async (tx, eventId, ids) => {
      if (!(await canCompare(tx, eventId, ids))) return [];
      giveBack ??= takePlace(eventId);
      if (!giveBack) throw new TooManyComparisons('Too many requests compare names');
      return readNames(tx, eventId, ids);
    });
  } finally {
    giveBack?.();
  }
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

/** How many households have several responses that count people, so that some may count twice. */
export const countRepeated = async (db: NodePgDatabase, eventId: string) =>
  [...(await countOfHouseholds(db, eventId)).values()].filter(({ counted }) => counted > 1).length;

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
  withPlace(async (readToCompare) => {
    const { households, names, ...rest } = await atOneMoment(db, async (tx) => {
      const names = await readToCompare(tx, eventId);
      const households = await listExpected(tx, eventId);
      const counts = await countOfHouseholds(tx, eventId);
      return {
        ...(await readGuests(tx, eventId, part)),
        ...{ households, names },
        repeated: households.filter(({ id }) => (counts.get(id)?.counted ?? 0) > 1)
      };
    });
    const suggestions = await suggest(eventId, households, names);
    return { ...rest, list: { households: byId(households), suggestions } satisfies ListOfHost };
  });

/** What `sortOut` needs of all responses, the oldest one first. */
function readAnswers(tx: NodePgDatabase, eventId: string) {
  const { guestName, isChild, status, companionAdults, companionChildren } = responseFields;
  const { id, addedByHost, householdId } = response;
  return tx
    .select({
      ...{ id, guestName, isChild, status, companionAdults, companionChildren },
      ...{ unconfirmed: isUnconfirmed, addedByHost, householdId },
      /** The personal link of the household leads to it. */
      via: sql<boolean>`${response.viaHouseholdId} is not null`
    })
    .from(response)
    .innerJoin(event, eq(event.id, response.eventId))
    .where(eq(response.eventId, eventId))
    .orderBy(asc(response.createdAt), asc(response.id));
}

/**
 * Who on the list is still missing, and for how many people the host has to plan. `silenceIsNo` once
 * no response counts as a no. `hasList` is false when nobody is expected.
 */
export const readMissing = (db: NodePgDatabase, eventId: string, silenceIsNo: boolean) =>
  withPlace(async (readToCompare) => {
    const { names, households, answers } = await atOneMoment(db, async (tx) => {
      const names = await readToCompare(tx, eventId);
      const households = await listExpected(tx, eventId);
      return { names, households, answers: await readAnswers(tx, eventId) };
    });
    const suggestions = await suggest(eventId, households, names);
    return {
      hasList: households.length > 0,
      ...sortOut({ households, answers, suggestions }, silenceIsNo)
    };
  });

/** One response with everything that helps to find its household. Undefined when it is gone. */
export const readUnassigned = (db: NodePgDatabase, eventId: string, id: string) =>
  withPlace(async (readToCompare) => {
    const found = await atOneMoment(db, async (tx) => {
      const names = await readToCompare(tx, eventId, [id]);
      const guest = await findGuest(tx, eventId, id);
      const [stored] = await tx
        .select({
          ...{ householdId: response.householdId, notOnList: response.notOnList },
          via: sql<boolean>`${response.viaHouseholdId} is not null`
        })
        .from(response)
        .where(and(eq(response.eventId, eventId), eq(response.id, id)));
      if (!guest || !stored) return undefined;
      const households = await listExpected(tx, eventId);
      const counts = await countOfHouseholds(tx, eventId);
      const { via } = stored;
      return { guest, decision: decisionOf(stored), via, households, counts, names };
    });
    if (!found) return undefined;
    const { guest, decision, via, households, counts, names } = found;
    return {
      ...{ guest, decision },
      /** It came over the personal link of its household, so nobody can assign it to another one. */
      isPersonal: via,
      households: households.map((it) => ({ ...it, responses: counts.get(it.id)?.all ?? 0 })),
      suggestion: (await suggest(eventId, households, names)).get(id)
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
  withPlace(async (readToCompare) => {
    const { households, names } = await atOneMoment(db, async (tx) => {
      const names = await readToCompare(tx, eventId);
      return { names, households: await listExpected(tx, eventId) };
    });
    const suggestions = await suggest(eventId, households, names);
    const certain = names.filter(({ id }) => suggestions.get(id)?.level === 'certain');
    return households.flatMap((household) =>
      certain
        .filter(({ id }) => suggestions.get(id)?.households[0] === household.id)
        .map(({ id, own }) => ({ id, guestName: own, household }))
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
 * gone or contains other people now, `personal` when it came over the personal link of its household,
 * which leads to it as long as that is valid, `gone` when this event has no such response, undefined without
 * the right to it.
 */
export async function assignResponse(
  db: NodePgDatabase,
  { publicId, token }: Allowed,
  id: string,
  to: { id: string; state: string } | typeof NOBODY | undefined,
  seen: Decision | undefined
): Promise<'assigned' | 'outdated' | 'altered' | 'personal' | 'gone' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found || !may('assign', found.phase)) return undefined;
    const eventId = found.event.id;
    const own = and(eq(response.eventId, eventId), eq(response.id, id));
    // The guest can delete the own response without the lock of the event.
    const [stored] = await tx
      .select({
        ...{ householdId: response.householdId, notOnList: response.notOnList },
        via: response.viaHouseholdId
      })
      .from(response)
      .where(own)
      .for('update');
    if (!stored) return 'gone';
    const wanted = to === undefined ? '' : to === NOBODY ? NOBODY : to.id;
    const current = decisionOf(stored);
    if (current === wanted) return 'assigned';
    if (stored.via) return 'personal';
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

/** Everything on the list that suggestions depend on. */
const namesOn = (households: StoredHousehold[]) =>
  JSON.stringify(households.map(({ id, people }) => [id, ...people.map(({ name }) => name)]));
const namesIn = ({ own, companions }: Names) => JSON.stringify([own, ...companions]);

/** How often the names are compared again when the list changes in the meantime. */
const MAX_ROUNDS = 3;

/**
 * Assigns the responses whose household was certain when the host saw them, and still is. Returns
 * whether all of the pairs are stored now, and undefined without the right to it.
 *
 * What is certain is calculated anew, before the lock of the event. Under the lock, this only looks
 * whether the list and the names are still the ones that were compared. So others do not wait for
 * long, and everything that has changed since stays as it is, also a response that has arrived.
 */
export async function confirmCertain(
  db: NodePgDatabase,
  { publicId, token }: Allowed,
  pairs: Pair[]
): Promise<'all' | 'some' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return withPlace((readToCompare) => confirmWith(readToCompare, db, { publicId, token }, pairs));
}

async function confirmWith(
  readToCompare: ReadToCompare,
  db: NodePgDatabase,
  { publicId, token }: Allowed,
  pairs: Pair[]
): Promise<'all' | 'some' | undefined> {
  for (let round = 1; ; round++) {
    const seen = await atOneMoment(db, async (tx) => {
      const hosted = await findHostedEvent(tx, publicId, token);
      if (!hosted) return undefined;
      const names = await readToCompare(tx, hosted.id, idsOf(pairs));
      const households = await listExpected(tx, hosted.id);
      return { eventId: hosted.id, households, names };
    });
    if (!seen) return undefined;
    const suggestions = await suggest(seen.eventId, seen.households, seen.names);
    const names = new Map(seen.names.map((it) => [it.id, namesIn(it)]));
    const certain = pairs.filter((pair) => {
      const suggestion = suggestions.get(pair.response);
      return suggestion?.level === 'certain' && suggestion.households[0] === pair.household;
    });
    const result = await db.transaction(async (tx) => {
      const found = await lockHosted(tx, token, publicId);
      if (!found || !may('assign', found.phase)) return undefined;
      const eventId = found.event.id;
      if (certain.length > 0) {
        const isSameList = namesOn(await listExpected(tx, eventId)) === namesOn(seen.households);
        // Another household may fit now, or this one no longer does.
        if (!isSameList) return round < MAX_ROUNDS ? 'again' : 'some';
        await store(tx, eventId, certain, names);
      }
      const stored = await tx
        .select({ id: response.id, householdId: response.householdId })
        .from(response)
        .where(and(eq(response.eventId, eventId), inArray(response.id, idsOf(pairs))));
      const householdOf = new Map(stored.map((it) => [it.id, it.householdId]));
      const isDone = pairs.every((pair) => householdOf.get(pair.response) === pair.household);
      return isDone ? 'all' : 'some';
    });
    if (result !== 'again') return result;
  }
}

const idsOf = (pairs: Pair[]) => [...new Set(pairs.map((it) => it.response))];

/** Stores these pairs, as long as nobody has decided yet and the response has the same `names`. */
async function store(
  tx: NodePgDatabase,
  eventId: string,
  pairs: Pair[],
  names: Map<string, string>
): Promise<void> {
  // Guests change and delete their own response without this lock. After this, they wait.
  await tx
    .select({ id: response.id })
    .from(response)
    .where(and(isUndecided(eventId), inArray(response.id, idsOf(pairs))))
    .orderBy(asc(response.id))
    .for('update');
  const now = await readNames(tx, eventId, idsOf(pairs));
  const unchangedOnes = new Set(
    now.filter((it) => namesIn(it) === names.get(it.id)).map(({ id }) => id)
  );
  const valid = pairs.filter((pair) => unchangedOnes.has(pair.response));
  if (valid.length === 0) return;
  await tx
    .update(response)
    .set({ ...unchanged, householdId: sql`pair.household` })
    .from(
      sql`unnest(${sql.param(valid.map((it) => it.response))}::uuid[],
        ${sql.param(valid.map((it) => it.household))}::uuid[]) as pair (response, household)`
    )
    .where(and(isUndecided(eventId), sql`${response.id} = pair.response`));
}
