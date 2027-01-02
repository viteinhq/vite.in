import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { may } from '#lib/event-rules.ts';
import { checkAnswers, type Answers } from '#lib/question.ts';
import {
  companionLimit,
  companionsAllowed,
  statusChoices,
  type ResponseRules
} from '#lib/response-rules.ts';
import { dateState } from '../event-state.ts';
import { stateOfPeople } from '../expected-state.ts';
import {
  composeResponse,
  linkPeople,
  type HouseholdInput,
  type Member
} from '../household-response.ts';
import { isCurrent } from '../response-state.ts';
import { hashToken } from '../token.ts';
import {
  invitationFields,
  isFull,
  isPaused,
  isPublicId,
  phase,
  visibleToGuests
} from './events.ts';
import { countHousehold, householdOf, readPeople } from './personal-links.ts';
import { listQuestions } from './questions.ts';
import { answer, companion, event, question, response } from './schema.ts';

/** The names of the tables stand in the text, because Drizzle leaves them out here. */
const countCompanions = (isChild: boolean) =>
  sql<number>`(select count(*)::int from companion
    where companion.response_id = response.id and companion.is_child = ${isChild})`;
const companionNames = (isChild: boolean) =>
  sql<
    string[]
  >`(select coalesce(array_agg(companion.name order by companion.name collate "C"), '{}')
    from companion where companion.response_id = response.id
      and companion.is_child = ${isChild} and companion.name is not null)`;

/** What a guest has responded. Leaves out the hash, so that it never gets near a page. */
export const responseFields = {
  guestName: response.guestName,
  isChild: response.isChild,
  status: response.status,
  note: response.note,
  companionAdults: countCompanions(false),
  companionChildren: countCompanions(true),
  /** Only of those who have one, in alphabetical order. */
  adultNames: companionNames(false),
  childNames: companionNames(true),
  answers: sql<Answers>`(select coalesce(jsonb_object_agg(answer.question_id, answer.value), '{}')
    from answer where answer.response_id = response.id)`
};
export const storedFields = { id: response.id, ...responseFields };

export type ResponseInput = Pick<
  typeof response.$inferSelect,
  'guestName' | 'isChild' | 'status' | 'note'
> & {
  companionAdults: number;
  companionChildren: number;
  /** At most as many as there are companions. */
  adultNames: string[];
  childNames: string[];
  /** As sent. Only answers to questions of the event are stored. */
  answers: Answers;
};

/**
 * What a guest has to show for a response: the token of its own link, or the one of a personal link,
 * which gives the right to the one response of its household.
 */
export type GuestRight = string | { personal: string };

/** The rights of a guest: the token belongs to exactly one response. */
const ownResponse = (right: GuestRight) =>
  typeof right === 'string'
    ? eq(response.editTokenHash, hashToken(right))
    : eq(response.viaHouseholdId, householdOf(right.personal));

/**
 * Finds the event for a new or changed response. A host who cancels or moves the event at the same
 * moment has to wait, or this waits for the host. So the answer is still right when we write.
 * New responses to one event also wait for each other, so that nobody counts too few of them.
 */
export async function lockEvent(tx: NodePgDatabase, publicId: string, isNew: boolean) {
  const [found] = await tx
    .select({
      id: event.id,
      phase,
      startsAt: event.startsAt,
      rescheduledAt: event.rescheduledAt,
      reinstatedAt: event.reinstatedAt,
      maxCompanions: event.maxCompanions,
      allowMaybe: event.allowMaybe,
      openReplies: event.openReplies,
      paused: isPaused,
      deleteAfter: event.deleteAfter
    })
    .from(event)
    .where(and(eq(event.publicId, publicId), visibleToGuests))
    .for(isNew ? 'no key update' : 'share');
  return found;
}

export async function findStored(tx: NodePgDatabase, eventId: string, right: GuestRight) {
  const [stored] = await tx
    .select({ ...storedFields, viaHouseholdId: response.viaHouseholdId })
    .from(response)
    .where(and(ownResponse(right), eq(response.eventId, eventId)));
  return stored;
}

/** Everybody in a response, the guest first, and who of them stands on the list. */
export async function readMembers(
  tx: NodePgDatabase,
  responseId: string
): Promise<[guest: Member, ...companions: Member[]]> {
  const [guest] = await tx
    .select({
      name: response.guestName,
      ...{ isChild: response.isChild, inviteeId: response.inviteeId }
    })
    .from(response)
    .where(eq(response.id, responseId));
  if (!guest) throw new Error('The response is missing');
  const companions = await tx
    .select({
      ...{ name: companion.name, isChild: companion.isChild, inviteeId: companion.inviteeId }
    })
    .from(companion)
    .where(eq(companion.responseId, responseId))
    .orderBy(asc(companion.isChild), sql`${companion.name} collate "C"`, asc(companion.id));
  return [guest, ...companions];
}

/** Whether both say the same. The order of the names does not matter. */
export const isSame = (stored: ResponseInput, input: ResponseInput) => {
  const sorted = (names: string[]) => JSON.stringify(names.toSorted());
  const answers = (all: Answers) => JSON.stringify(Object.entries(all).sort());
  return (
    stored.guestName === input.guestName &&
    stored.isChild === input.isChild &&
    stored.status === input.status &&
    stored.note === input.note &&
    stored.companionAdults === input.companionAdults &&
    stored.companionChildren === input.companionChildren &&
    sorted(stored.adultNames) === sorted(input.adultNames) &&
    sorted(stored.childNames) === sorted(input.childNames) &&
    answers(stored.answers) === answers(input.answers)
  );
};

/** What belongs to a response besides its own row. */
export async function addDetails(
  tx: NodePgDatabase,
  { id: responseId, eventId }: { id: string; eventId: string },
  input: ResponseInput,
  companions: Member[] = linkPeople(input, []).companions
) {
  const all = companions.map((member) => ({ responseId, ...member }));
  if (all.length > 0) await tx.insert(companion).values(all);
  const answers = Object.entries(input.answers).map(([questionId, value]) => ({
    ...{ eventId, responseId, questionId, value }
  }));
  if (answers.length > 0) await tx.insert(answer).values(answers);
}

/**
 * Compares the answers with the questions as they are now. The caller holds the lock of the event,
 * so that no question changes before the answers are stored. Undefined with an answer to a question
 * of another event. An answer to a question that no longer exists is left out.
 */
export async function settle(tx: NodePgDatabase, eventId: string, sent: ResponseInput) {
  const questions = await listQuestions(tx, eventId);
  const others = Object.keys(sent.answers).filter((id) => !questions.some((it) => it.id === id));
  if (others.length > 0) {
    const foreign = await tx.$count(question, inArray(question.id, others));
    if (foreign > 0) return undefined;
  }
  const { answers, problems } = checkAnswers(questions, sent.answers, sent.status);
  const nobody = { companionAdults: 0, companionChildren: 0, adultNames: [], childNames: [] };
  const input: ResponseInput = { ...sent, ...(sent.status === 'no' && nobody), answers };
  return { input, questions, isComplete: Object.keys(problems).length === 0 };
}

/** The columns of the response itself. */
export const rowOf = ({ guestName, isChild, status, note }: ResponseInput) => ({
  ...{ guestName, isChild, status, note }
});

/** After the lock, so later than every change of the event that has come before. */
export const rightNow = sql`clock_timestamp()`;

type Refusal = 'unavailable' | 'crowded' | 'unanswered';

/** Why a response does not fit to what the host allows and asks. */
export function refusal(
  rules: ResponseRules,
  { input, isComplete }: { input: ResponseInput; isComplete: boolean },
  stored?: ResponseInput
): Refusal | undefined {
  if (!statusChoices(rules, stored).includes(input.status)) return 'unavailable';
  if (input.companionAdults + input.companionChildren > companionLimit(rules, stored)) {
    return 'crowded';
  }
  return isComplete ? undefined : 'unanswered';
}

export type Created = ResponseInput & { id: string; deleteAfter: Date };
type Settled = NonNullable<Awaited<ReturnType<typeof settle>>>;
type Locked = NonNullable<Awaited<ReturnType<typeof lockEvent>>>;

/**
 * Why the event takes no new response with this form, as it is under the lock. `stored` is the one
 * that the form has created before, and `way` how somebody responds.
 */
export async function refuseNew(
  tx: NodePgDatabase,
  found: Locked,
  {
    way,
    settled,
    stored,
    dateOf
  }: {
    way: 'respond' | 'respondPersonally';
    settled: Settled;
    stored: unknown;
    dateOf: string;
  }
): Promise<Refusal | 'closed' | 'paused' | 'full' | 'moved' | 'different' | undefined> {
  if (!may('change', found.phase)) return 'closed';
  if (!may(way, found.phase)) return 'paused';
  // A query of its own: one that waits for the lock still counts what was there before.
  const [size] = await tx.select({ full: isFull }).from(event).where(eq(event.id, found.id));
  if (size?.full) return 'full';
  if (dateState(found) !== dateOf) return 'moved';
  if (stored) return 'different';
  return refusal(found, settled);
}

/**
 * Stores a response. When the same form arrives again, nothing is created or changed. The result is
 * the response that exists already, or `different` if the form contains something else now.
 * `personal` while only people with a personal link can respond, `closed` when the event has started
 * or is cancelled, `paused` while the host takes no responses,
 * `moved` when the form was opened for another date, so that the guest sees the new one first,
 * `full` when the event has its maximum of them, `crowded` with more companions than the host
 * allows, `unavailable` with a status that the host has switched off, and `unanswered` when an
 * answer to a question is missing or wrong. Undefined when guests cannot open the event, or when the token or an
 * answer belongs to another one.
 */
export async function createResponse(
  db: NodePgDatabase,
  publicId: string,
  token: string,
  sent: ResponseInput,
  dateOf: string
): Promise<
  | (Created | Refusal | 'closed' | 'paused' | 'full' | 'moved' | 'different' | 'personal')
  | undefined
> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockEvent(tx, publicId, true);
    if (!found) return undefined;
    const { id: eventId, deleteAfter } = found;
    const settled = await settle(tx, eventId, sent);
    if (!settled) return undefined;
    const { input } = settled;
    const stored = await findStored(tx, eventId, token);
    if (stored && isSame(stored, input)) return { ...stored, deleteAfter };
    if (may('respond', found.phase) && !found.openReplies) return 'personal';
    const refused = await refuseNew(tx, found, { way: 'respond', settled, stored, dateOf });
    if (refused) return refused;
    const [created] = await tx
      .insert(response)
      .values({
        ...{ ...rowOf(input), eventId, editTokenHash: hashToken(token) },
        confirmedAt: rightNow
      })
      .onConflictDoNothing({ target: response.editTokenHash })
      .returning({ id: response.id });
    if (!created) return undefined;
    await addDetails(tx, { id: created.id, eventId }, input);
    return { ...input, id: created.id, deleteAfter };
  });
}

/** Finds where the link of a guest leads to, and until when. */
export async function findResponseLink(db: NodePgDatabase, token: string) {
  const [found] = await db
    .select({ publicId: event.publicId, deleteAfter: event.deleteAfter })
    .from(response)
    .innerJoin(event, eq(event.id, response.eventId))
    .where(and(ownResponse(token), visibleToGuests));
  return found;
}

/**
 * Returns the response only if the token belongs to it and it belongs to this event. `household` is
 * the number of people in the household whose personal link leads to it, too.
 */
export async function findOwnResponse(db: NodePgDatabase, publicId: string, right: GuestRight) {
  if (!isPublicId(publicId)) return undefined;
  const [found] = await db
    .select({
      response: storedFields,
      confirmedAt: response.confirmedAt,
      createdAt: response.createdAt,
      changedByHost: sql<boolean>`${response.changedByHostAt} is not null`,
      viaHouseholdId: response.viaHouseholdId,
      event: invitationFields
    })
    .from(response)
    .innerJoin(event, eq(event.id, response.eventId))
    .where(and(ownResponse(right), eq(event.publicId, publicId), visibleToGuests));
  if (!found) return undefined;
  const { viaHouseholdId: via, ...rest } = found;
  // Any other response has nothing to do with the list of the host, so this never reads it.
  return { ...rest, household: via ? await countHousehold(db, via) : undefined };
}

/**
 * Changes the response that belongs to the token. The ID only makes sure that it is still the one
 * the guest has seen, because another tab may have opened another response in the meantime. For the
 * other results, see `createResponse`.
 *
 * `state` is what the form was opened for. `outdated` when the response says something else now, so
 * that the guest sees it first. A form without a state only counts while the host has corrected
 * nothing. `dateOf` is the state of the date in the same form, see `createResponse` for `moved`.
 *
 * The form of a household names people of its list instead. `altered` when the list is another one
 * now, and `nobody` when it names nobody who comes.
 */
export async function changeResponse(
  db: NodePgDatabase,
  publicId: string,
  right: GuestRight,
  id: string,
  sent: ResponseInput | HouseholdInput,
  dateOf: string,
  state?: string
): Promise<
  'changed' | 'closed' | 'moved' | 'outdated' | 'altered' | 'nobody' | Refusal | undefined
> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockEvent(tx, publicId, false);
    if (!found) return undefined;
    const eventId = found.id;
    // A second change of the same response waits here, or its deletion, before anything is read.
    const [locked] = await tx
      .select({ changedByHostAt: response.changedByHostAt })
      .from(response)
      .where(ownResponse(right))
      .for('update');
    const stored = await findStored(tx, eventId, right);
    if (stored?.id !== id) return undefined;
    const members = await readMembers(tx, id);
    const via = stored.viaHouseholdId;
    const people = via ? await readPeople(tx, via) : [];
    let composed: { input: ResponseInput; known: Member[] } | undefined;
    if ('chosen' in sent) {
      if (stateOfPeople(people) !== sent.peopleState) return 'altered';
      const result = composeResponse({ people, stored: { ...stored, members } }, sent);
      if (result === 'foreign') return undefined;
      // Somebody else has taken them out since.
      if (result === 'gone') return 'outdated';
      if (typeof result === 'string') return result;
      composed = result;
    } else composed = { input: sent, known: members };
    const settled = await settle(tx, eventId, composed.input);
    if (!settled) return undefined;
    if (!may('change', found.phase)) return 'closed';
    if (dateState(found) !== dateOf) return 'moved';
    const { input, questions } = settled;
    // Also when the same form arrives twice. Then the second one finds what the first has stored.
    const isStored = isSame(stored, input);
    const isKnown = state ? isCurrent(state, stored, questions) : !locked?.changedByHostAt;
    if (!isKnown && !isStored) return 'outdated';
    // A household comes as it is listed, whichever of the links its form belongs to.
    const size = via ? people.length : undefined;
    const maxCompanions = companionsAllowed(found.maxCompanions, size);
    const refused = refusal({ ...found, maxCompanions }, settled, stored);
    if (refused) return refused;
    const { inviteeId, companions } = linkPeople(input, composed.known, members[0]);
    await tx
      .update(response)
      .set({
        ...{ ...rowOf(input), inviteeId },
        confirmedAt: rightNow,
        ...(input.status !== stored.status && { guestStatusAt: sql`now()` }),
        ...(!isStored && { changedByHostAt: null })
      })
      .where(eq(response.id, id));
    await tx.delete(companion).where(eq(companion.responseId, id));
    await tx.delete(answer).where(eq(answer.responseId, id));
    await addDetails(tx, { id, eventId }, input, companions);
    return 'changed';
  });
}

/**
 * Stores that the guest agrees to the date as it is now. Everything else stays as it is, so also a
 * guest with more companions than the host allows by now can do it, and after the deadline nobody
 * becomes late. Twice does no harm. The ID has the same purpose as in `changeResponse`, and `dateOf`
 * as in `createResponse`. `declined` when the guest does not come.
 */
export async function confirmResponse(
  db: NodePgDatabase,
  publicId: string,
  right: GuestRight,
  id: string,
  dateOf: string
): Promise<'confirmed' | 'closed' | 'moved' | 'declined' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockEvent(tx, publicId, false);
    if (!found) return undefined;
    const own = and(ownResponse(right), eq(response.eventId, found.id), eq(response.id, id));
    const [stored] = await tx
      .select({ status: response.status })
      .from(response)
      .where(own)
      .for('update');
    if (!stored) return undefined;
    if (!may('confirm', found.phase)) return 'closed';
    if (dateState(found) !== dateOf) return 'moved';
    if (stored.status === 'no') return 'declined';
    await tx.update(response).set({ confirmedAt: rightNow }).where(own);
    return 'confirmed';
  });
}

/** Whether this event still has the response, whoever it belongs to. */
export const isStored = async (db: NodePgDatabase, publicId: string, id: string) =>
  (
    await db
      .select({ id: response.id })
      .from(response)
      .innerJoin(event, eq(event.id, response.eventId))
      .where(and(eq(response.id, id), eq(event.publicId, publicId)))
  ).length > 0;

/**
 * Deletes the response that belongs to the token, with everything that belongs to it. This is
 * possible as long as the event exists for guests, whatever its state. The ID has the same purpose
 * as in `changeResponse`. `gone` when neither the token nor the ID leads to a response any more.
 * Undefined when the token does not belong to the one that the form is about.
 */
export async function deleteResponse(
  db: NodePgDatabase,
  publicId: string,
  token: string,
  id: string
): Promise<'deleted' | 'gone' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  const [found] = await db
    .select({
      id: response.id,
      publicId: event.publicId,
      phase,
      visible: sql<boolean>`${visibleToGuests}`
    })
    .from(response)
    .innerJoin(event, eq(event.id, response.eventId))
    .where(ownResponse(token));
  if (!found) return (await isStored(db, publicId, id)) ? undefined : 'gone';
  if (found.id !== id || found.publicId !== publicId || !found.visible) return undefined;
  if (!may('withdraw', found.phase)) return undefined;
  await db.delete(response).where(and(ownResponse(token), eq(response.id, id)));
  return 'deleted';
}

export const countResponses = (db: NodePgDatabase, eventId: string) =>
  db.$count(response, eq(response.eventId, eventId));
