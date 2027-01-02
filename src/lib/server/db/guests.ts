import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { may } from '#lib/event-rules.ts';
import type { Person } from '#lib/expected.ts';
import type { Question } from '#lib/question.ts';
import type { ResponseStatus } from '#lib/response-rules.ts';
import { countPeople } from '#lib/response.ts';
import { dateState } from '../event-state.ts';
import { stateOfPeople } from '../expected-state.ts';
import { linkPeople } from '../household-response.ts';
import { isCurrent } from '../response-state.ts';
import { isFull, isPublicId, isUnconfirmed } from './events.ts';
import { findHostedEvent, lockHosted } from './host-links.ts';
import { listExpected } from './expected.ts';
import { atOneMoment } from './one-moment.ts';
import { listQuestions } from './questions.ts';
import {
  addDetails,
  isSame,
  readMembers,
  responseFields,
  rightNow,
  rowOf,
  storedFields,
  type ResponseInput
} from './responses.ts';
import { answer, companion, event, household, invitee, question, response } from './schema.ts';

// What the host sees and does with the responses to an event. Whoever reads has checked the right to
// it with `requireHost`. Whatever changes something checks it again, under a lock.

/** The most responses, or answers to one question, that a page shows. */
export const PAGE_SIZE = 50;
/** How many written answers stand below their question, before a page of its own shows all. */
export const PREVIEW_SIZE = 3;

const { answers, ...withoutAnswers } = responseFields;

/** What a list says about a response. The answers are left out, because they can be long. */
const guestFields = {
  id: response.id,
  ...withoutAnswers,
  addedByHost: response.addedByHost,
  /** Has not agreed to the date as it is now. */
  unconfirmed: isUnconfirmed,
  /** When the guest has decided, or when the host has added the guest. */
  decidedAt: response.guestStatusAt,
  /**
   * The guest has decided after the deadline that applies today. This is about what guests do, so
   * somebody whom the host has added is never late.
   */
  late: sql<boolean>`not ${response.addedByHost}
    and coalesce(${response.guestStatusAt} >= ${event.rsvpDeadline}, false)`
};

/**
 * How many questions with a duty a guest who comes has not answered. The host has entered some
 * without asking them.
 */
const unanswered = sql<number>`(select count(*)::int from question
  where question.event_id = response.event_id and question.required and response.status = 'yes'
    and not response.added_by_host
    and not exists (select from answer
      where answer.response_id = response.id and answer.question_id = question.id))`;

/** Counts all persons and all responses of an event. */
export async function readNumbers(db: NodePgDatabase, eventId: string) {
  const { isChild, status, companionAdults, companionChildren } = responseFields;
  const all = await db
    .select({
      ...{ isChild, status, companionAdults, companionChildren },
      unconfirmed: isUnconfirmed
    })
    .from(response)
    .innerJoin(event, eq(event.id, response.eventId))
    .where(eq(response.eventId, eventId));
  const of = (status: ResponseStatus) => all.filter((it) => it.status === status).length;
  return {
    people: countPeople(all),
    /** Those among them who have not confirmed the new date. */
    unconfirmed: countPeople(all.filter((it) => it.unconfirmed)),
    responses: { all: all.length, yes: of('yes'), maybe: of('maybe'), no: of('no') }
  };
}

/** The part of a long list that a page shows. Pages count from 1. The last one follows the total. */
export function partOf(total: number, wanted: number) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, wanted), pages);
  const offset = (page - 1) * PAGE_SIZE;
  return {
    ...{ page, pages, total, offset },
    ...{ from: Math.min(offset + 1, total), to: Math.min(offset + PAGE_SIZE, total) }
  };
}

/**
 * The numbers of all responses, and one page of those with this status, the newest one first. Needs
 * `atOneMoment`.
 */
export async function readGuests(
  tx: NodePgDatabase,
  eventId: string,
  { status, page }: { status?: ResponseStatus; page: number }
) {
  const numbers = await readNumbers(tx, eventId);
  const part = partOf(numbers.responses[status ?? 'all'], page);
  const guests = await tx
    .select({
      ...{ ...guestFields, unanswered },
      ...{ householdId: response.householdId, notOnList: response.notOnList },
      /** It came over the personal link of its household, which still leads to it. */
      isPersonal: sql<boolean>`${response.viaHouseholdId} is not null`
    })
    .from(response)
    .innerJoin(event, eq(event.id, response.eventId))
    .where(and(eq(response.eventId, eventId), status ? eq(response.status, status) : undefined))
    .orderBy(desc(response.guestStatusAt), asc(response.id))
    .limit(PAGE_SIZE)
    .offset(part.offset);
  return { ...numbers, part, guests };
}

/** Responses with their answers, the oldest one first: all of them, or those with these IDs. */
export const listGuests = (db: NodePgDatabase, eventId: string, ids?: string[]) =>
  db
    .select({ ...guestFields, answers })
    .from(response)
    .innerJoin(event, eq(event.id, response.eventId))
    .where(and(eq(response.eventId, eventId), ids && inArray(response.id, ids)))
    .orderBy(asc(response.createdAt), asc(response.id));

/** A response in a file, with the people of its household as they stand on the list. */
export type ListedGuest = Awaited<ReturnType<typeof listGuests>>[number] & { household: Person[] };

/** What the link of a host gives the right to. */
interface Right {
  publicId: string;
  token: string;
}

/**
 * What a file with all guests contains: their order, the questions, and whether the host has a list
 * of expected guests. Undefined when the host may not manage the event any more.
 */
export const readOrder = (db: NodePgDatabase, { publicId, token }: Right) =>
  atOneMoment(db, async (tx) => {
    const hosted = await findHostedEvent(tx, publicId, token);
    if (!hosted) return undefined;
    const all = await tx
      .select({ id: response.id })
      .from(response)
      .where(eq(response.eventId, hosted.id))
      .orderBy(asc(response.createdAt), asc(response.id));
    return {
      ids: all.map(({ id }) => id),
      questions: await listQuestions(tx, hosted.id),
      hasList: (await tx.$count(household, eq(household.eventId, hosted.id))) > 0
    };
  });

/**
 * These responses of an event, only while the host may still manage it. Undefined afterwards, also
 * once the event is deleted. Both belong to the same moment.
 */
export const readPiece = (db: NodePgDatabase, { publicId, token }: Right, ids: string[]) =>
  atOneMoment(db, async (tx) => {
    const hosted = await findHostedEvent(tx, publicId, token);
    if (!hosted || ids.length === 0) return hosted && [];
    const people = await tx
      .select({ id: response.id, name: invitee.name, isChild: invitee.isChild })
      .from(response)
      .innerJoin(invitee, eq(invitee.householdId, response.householdId))
      .where(and(eq(response.eventId, hosted.id), inArray(response.id, ids)))
      .orderBy(asc(invitee.position));
    const guests = await listGuests(tx, hosted.id, ids);
    return guests.map((guest): ListedGuest => ({
      ...guest,
      household: people.filter(({ id }) => id === guest.id)
    }));
  });

/** One response of this event with everything that belongs to it. */
export async function findGuest(db: NodePgDatabase, eventId: string, id: string) {
  const [found] = await db
    .select({ ...guestFields, answers })
    .from(response)
    .innerJoin(event, eq(event.id, response.eventId))
    .where(and(eq(response.eventId, eventId), eq(response.id, id)));
  return found;
}

/** How many of the guests who come, and of those who may come. */
export interface ByStatus {
  yes: number;
  maybe: number;
}
export interface Summary {
  question: Question;
  answered: ByStatus;
  unanswered: ByStatus;
  /** How often each answer was chosen. Empty for a question whose answers are written. */
  chosen: Record<string, ByStatus>;
  /** The first written answers. */
  written: { guestName: string; status: ResponseStatus; value: string }[];
}

const isChosen = ({ type }: Pick<Question, 'type'>) => type === 'choice' || type === 'yes_no';

/** Those who come stand before those who may come. */
const writtenAnswers = (tx: NodePgDatabase, eventId: string, questionId: string) =>
  tx
    .select({ guestName: response.guestName, status: response.status, value: answer.value })
    .from(answer)
    .innerJoin(response, eq(response.id, answer.responseId))
    .where(and(eq(answer.eventId, eventId), eq(answer.questionId, questionId)))
    .orderBy(sql`${response.status} <> 'yes'`, desc(response.guestStatusAt), asc(response.id));

/** What all guests have answered, question by question. */
export function summarizeAnswers(db: NodePgDatabase, eventId: string): Promise<Summary[]> {
  return atOneMoment(db, async (tx) => {
    const { responses } = await readNumbers(tx, eventId);
    const value = sql<string | null>`case when ${question.type} in ('choice', 'yes_no')
      then ${answer.value} end`;
    const counted = await tx
      .select({ id: question.id, status: response.status, value, count: count() })
      .from(answer)
      .innerJoin(question, eq(question.id, answer.questionId))
      .innerJoin(response, eq(response.id, answer.responseId))
      .where(eq(answer.eventId, eventId))
      .groupBy(question.id, response.status, value);
    const summaries: Summary[] = [];
    for (const asked of await listQuestions(tx, eventId)) {
      const answered: ByStatus = { yes: 0, maybe: 0 };
      const chosen: Summary['chosen'] = {};
      for (const { id, status, value, count } of counted) {
        // Whoever does not come has no answers.
        if (id !== asked.id || status === 'no') continue;
        answered[status] += count;
        if (value !== null) (chosen[value] ??= { yes: 0, maybe: 0 })[status] = count;
      }
      summaries.push({
        ...{ question: asked, answered, chosen },
        unanswered: {
          yes: responses.yes - answered.yes,
          maybe: responses.maybe - answered.maybe
        },
        written: isChosen(asked)
          ? []
          : await writtenAnswers(tx, eventId, asked.id).limit(PREVIEW_SIZE)
      });
    }
    return summaries;
  });
}

/** One page of the written answers to a question. Undefined when this event has no such question. */
export function readWritten(db: NodePgDatabase, eventId: string, questionId: string, page: number) {
  return atOneMoment(db, async (tx) => {
    const asked = (await listQuestions(tx, eventId)).find(({ id }) => id === questionId);
    if (!asked || isChosen(asked)) return undefined;
    const part = partOf(await tx.$count(answer, eq(answer.questionId, questionId)), page);
    const written = await writtenAnswers(tx, eventId, questionId)
      .limit(PAGE_SIZE)
      .offset(part.offset);
    return { question: asked, part, written };
  });
}

/** What a host has to show for a change. */
interface Right {
  publicId: string;
  token: string;
}

/**
 * Adds somebody who has told the host. Nobody gets a link for this response. The limit for
 * companions and the setting for «maybe» are for guests, so they do not count here.
 *
 * `key` belongs to the form. When the same form arrives again, nothing is added. `different` if it
 * says something else now. `closed` when the event is cancelled or a draft, `full` when it has its
 * maximum of responses, `moved` when the form was opened for another date, undefined without the
 * right to it.
 *
 * `to` is the household that this response belongs to. `taken` when it has one already, or when it is
 * no longer as the host has seen it.
 */
export async function addGuest(
  db: NodePgDatabase,
  { publicId, token }: Right,
  key: string,
  input: ResponseInput,
  dateOf: string,
  to?: { id: string; state: string }
): Promise<'added' | 'closed' | 'full' | 'moved' | 'different' | 'taken' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    // New responses of guests wait for this lock, too. So nobody counts too few of them.
    const found = await lockHosted(tx, token, publicId);
    if (!found) return undefined;
    const eventId = found.event.id;
    const [stored] = await tx
      .select(storedFields)
      .from(response)
      .where(and(eq(response.eventId, eventId), eq(response.entryKey, key)));
    if (stored && isSame(stored, input)) return 'added';
    if (!may('enter', found.phase)) return 'closed';
    const [size] = await tx.select({ full: isFull }).from(event).where(eq(event.id, eventId));
    if (size?.full) return 'full';
    if (dateState(found.event) !== dateOf) return 'moved';
    if (stored) return 'different';
    if (to) {
      const chosen = (await listExpected(tx, eventId)).find(({ id }) => id === to.id);
      if (!chosen || stateOfPeople(chosen.people) !== to.state) return 'taken';
      const ofHousehold = and(eq(response.eventId, eventId), eq(response.householdId, to.id));
      if ((await tx.$count(response, ofHousehold)) > 0) return 'taken';
    }
    const [created] = await tx
      .insert(response)
      .values({
        ...{ ...rowOf(input), eventId, addedByHost: true, entryKey: key, householdId: to?.id },
        confirmedAt: rightNow
      })
      .returning({ id: response.id });
    if (!created) throw new Error('The guest was not added');
    await addDetails(tx, { id: created.id, eventId }, input);
    return 'added';
  });
}

/** What a host can correct. Everything else belongs to the guest. */
export type Correction = Pick<
  ResponseInput,
  'status' | 'companionAdults' | 'companionChildren' | 'adultNames' | 'childNames'
>;

/**
 * Corrects a response of this event. «No» deletes companions and answers. It never changes when the
 * guest has decided, so nobody becomes late. Another status means that the host has asked, so it
 * also confirms the date. Then `dateOf` counts as in `addGuest`. Other companions confirm nothing.
 *
 * `outdated` when the response is no longer as in `state`, so when the host has not seen what it
 * says now, `moved` when the date is another one. `gone` when this event has no such response, `closed` when the event is cancelled or a
 * draft, undefined without the right to it.
 */
export async function correctGuest(
  db: NodePgDatabase,
  { publicId, token }: Right,
  id: string,
  state: string | undefined,
  { status, companionAdults, companionChildren, adultNames, childNames }: Correction,
  dateOf: string
): Promise<'changed' | 'closed' | 'moved' | 'outdated' | 'gone' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found) return undefined;
    const eventId = found.event.id;
    const own = and(eq(response.eventId, eventId), eq(response.id, id));
    // The guest can delete the own response without the lock of the event.
    await tx.select({ id: response.id }).from(response).where(own).for('update');
    const [stored] = await tx.select(storedFields).from(response).where(own);
    if (!stored) return 'gone';
    if (!may('enter', found.phase)) return 'closed';
    const input: ResponseInput = {
      ...stored,
      ...{ status, companionAdults, companionChildren, adultNames, childNames },
      answers: status === 'no' ? {} : stored.answers
    };
    if (isSame(stored, input)) return 'changed';
    const confirms = status !== stored.status;
    if (confirms && dateState(found.event) !== dateOf) return 'moved';
    if (!state || !isCurrent(state, stored, await listQuestions(tx, eventId))) return 'outdated';
    const members = await readMembers(tx, id);
    const { companions } = linkPeople(input, members, members[0]);
    await tx
      .update(response)
      .set({ status, changedByHostAt: sql`now()`, ...(confirms && { confirmedAt: rightNow }) })
      .where(own);
    await tx.delete(companion).where(eq(companion.responseId, id));
    if (status === 'no') await tx.delete(answer).where(eq(answer.responseId, id));
    await addDetails(tx, { id, eventId }, { ...input, answers: {} }, companions);
    return 'changed';
  });
}

/**
 * Stores that this guest has told the host to agree to the new date. Changes nothing else. `same`
 * when there is nothing to confirm, `moved` when the form was opened for another date, `gone` when
 * this event has no such response, `closed` when it has started or is cancelled, undefined without
 * the right to it.
 */
export async function confirmGuest(
  db: NodePgDatabase,
  { publicId, token }: Right,
  id: string,
  dateOf: string
): Promise<'confirmed' | 'same' | 'closed' | 'moved' | 'gone' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found) return undefined;
    const own = and(eq(response.eventId, found.event.id), eq(response.id, id));
    // The guest can delete the own response without the lock of the event.
    await tx.select({ id: response.id }).from(response).where(own).for('update');
    const [stored] = await tx
      .select({ unconfirmed: isUnconfirmed })
      .from(response)
      .innerJoin(event, eq(event.id, response.eventId))
      .where(own);
    if (!stored) return 'gone';
    if (!may('vouch', found.phase)) return 'closed';
    if (dateState(found.event) !== dateOf) return 'moved';
    if (!stored.unconfirmed) return 'same';
    await tx.update(response).set({ confirmedAt: rightNow }).where(own);
    return 'confirmed';
  });
}

/**
 * The responses of guests with more companions than the host allows by now, with the number of their
 * companions. A lower limit takes nobody away. A household that responds over its personal link may
 * come as it is listed. The names are in alphabetical order.
 */
export async function listCrowded(
  db: NodePgDatabase,
  { id, maxCompanions }: { id: string; maxCompanions: number }
) {
  const companions = sql<number>`(select count(*)::int from companion
    where companion.response_id = response.id)`;
  // The same as `companionsAllowed`.
  const household = sql`(select count(*)::int from invitee
    where invitee.household_id = response.via_household_id)`;
  const allowed = sql`(case when ${household} > 1 then ${household} - 1 else ${maxCompanions} end)`;
  return db
    .select({ guestName: response.guestName, companions })
    .from(response)
    .where(
      and(
        eq(response.eventId, id),
        eq(response.addedByHost, false),
        sql`${companions} > ${allowed}`
      )
    )
    .orderBy(asc(response.guestName), asc(response.id));
}

/**
 * Removes a response of this event with everything that belongs to it, whatever the state of the
 * event. Twice does no harm. False without the right to it.
 */
export async function removeGuest(
  db: NodePgDatabase,
  { publicId, token }: Right,
  id: string
): Promise<boolean> {
  if (!isPublicId(publicId)) return false;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found || !may('remove', found.phase)) return false;
    await tx.delete(response).where(and(eq(response.eventId, found.event.id), eq(response.id, id)));
    return true;
  });
}
