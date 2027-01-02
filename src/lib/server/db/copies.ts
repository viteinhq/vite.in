import { and, asc, count, eq, gt, inArray, sql, type InferSelectModel } from 'drizzle-orm';
import { TransactionRollbackError } from 'drizzle-orm/errors';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { PgTable } from 'drizzle-orm/pg-core';
import { randomUUID } from 'node:crypto';
import { may } from '#lib/event-rules.ts';
import { hashToken } from '../token.ts';
import { createEvent, isPublicId } from './events.ts';
import { lockHosted, validLink, type Right } from './host-links.ts';
import { asset, event, fileDeletion, hostLink, household, invitee, question } from './schema.ts';
import type { answer, companion, guestLink, response } from './schema.ts';

/**
 * What happens to a column when a host copies an event: the copy takes it over, gets a value of its
 * own, or stays without it.
 */
type Rule = 'copied' | 'new' | 'never';
type Rules<Table extends PgTable> = Record<keyof InferSelectModel<Table>, Rule>;

/**
 * Every column of every table, see docs/specs/2.6. The code below copies exactly what is `copied`
 * here, and `copies.test.ts` fails for a column or a table that is missing.
 */
export const COPYING = {
  event: {
    id: 'new',
    publicId: 'new',
    title: 'copied',
    description: 'copied',
    theme: 'copied',
    themeVariant: 'copied',
    highlight: 'copied',
    locale: 'copied',
    startsAt: 'new',
    endsAt: 'never',
    timezone: 'copied',
    locationName: 'copied',
    address: 'copied',
    rsvpDate: 'never',
    rsvpDeadline: 'never',
    /** Means nothing without a deadline, so it is open again. */
    silenceMeans: 'new',
    maxCompanions: 'copied',
    allowMaybe: 'copied',
    /** Whether the open invitation takes responses. Personal links never come along. */
    openReplies: 'copied',
    responsesClosedAt: 'never',
    status: 'new',
    previousDetails: 'never',
    detailsChangedAt: 'never',
    rescheduledAt: 'never',
    reinstatedAt: 'never',
    cancelMessage: 'never',
    calendarSequence: 'new',
    hostName: 'copied',
    deleteAfter: 'new',
    createdAt: 'new',
    updatedAt: 'new'
  } satisfies Rules<typeof event>,
  question: {
    id: 'new',
    eventId: 'new',
    label: 'copied',
    type: 'copied',
    options: 'copied',
    required: 'copied',
    position: 'copied'
  } satisfies Rules<typeof question>,
  /** Only the picture of the host. The one for chats is made when the copy is published. */
  asset: {
    id: 'new',
    eventId: 'new',
    kind: 'copied',
    storageKey: 'new',
    alt: 'copied',
    focus: 'copied',
    createdAt: 'new'
  } satisfies Rules<typeof asset>,
  /** Only if the host asks for it, like the people in it. */
  household: {
    id: 'new',
    eventId: 'new',
    position: 'copied',
    createdAt: 'new',
    updatedAt: 'new',
    entryKey: 'never',
    entryLine: 'never',
    remindedAt: 'never'
  } satisfies Rules<typeof household>,
  invitee: {
    id: 'new',
    householdId: 'new',
    name: 'copied',
    isChild: 'copied',
    position: 'copied'
  } satisfies Rules<typeof invitee>,
  /** The copy has exactly one link, and it is a new one. */
  hostLink: {
    id: 'new',
    eventId: 'new',
    tokenHash: 'new',
    label: 'never',
    revokedAt: 'never',
    createdAt: 'new'
  } satisfies Rules<typeof hostLink>,
  /** Personal links belong to this one event. The households of a copy begin without any. */
  guestLink: {
    id: 'never',
    eventId: 'never',
    householdId: 'never',
    responseId: 'never',
    tokenHash: 'never',
    revokedAt: 'never',
    createdAt: 'never'
  } satisfies Rules<typeof guestLink>,
  /** Guests have given their names and answers for this one event. */
  response: {
    id: 'never',
    eventId: 'never',
    guestName: 'never',
    isChild: 'never',
    status: 'never',
    note: 'never',
    editTokenHash: 'never',
    guestStatusAt: 'never',
    confirmedAt: 'never',
    addedByHost: 'never',
    changedByHostAt: 'never',
    entryKey: 'never',
    householdId: 'never',
    viaHouseholdId: 'never',
    inviteeId: 'never',
    notOnList: 'never',
    createdAt: 'never',
    updatedAt: 'never'
  } satisfies Rules<typeof response>,
  companion: {
    id: 'never',
    responseId: 'never',
    name: 'never',
    isChild: 'never',
    inviteeId: 'never'
  } satisfies Rules<typeof companion>,
  answer: {
    eventId: 'never',
    responseId: 'never',
    questionId: 'never',
    value: 'never'
  } satisfies Rules<typeof answer>,
  /** Belongs to no event. */
  fileDeletion: { fileName: 'never', notBefore: 'never' } satisfies Rules<typeof fileDeletion>
};

type Copied<Of> = { [Name in keyof Of]: Of[Name] extends 'copied' ? Name : never }[keyof Of];

/** The part of a row that a copy takes over. */
function takeOver<Of extends Record<string, Rule>, Row extends Record<keyof Of, unknown>>(
  row: Row,
  rules: Of
): Pick<Row, Copied<Of>> {
  const names = Object.keys(rules).filter((name) => rules[name] === 'copied');
  return Object.fromEntries(names.map((name) => [name, row[name]])) as Pick<Row, Copied<Of>>;
}

/** What the host decides about a copy. */
export interface CopyInput {
  /** The new link of its host. It belongs to the form, so that sending it twice copies once. */
  token: string;
  startsAt: Date;
  withGuests: boolean;
}

/** What the caller has done with the files of the picture before. */
export interface CopiedPicture {
  /** Whose files it has found. Undefined when the event had no picture. */
  of: string | undefined;
  /** The new ones. Missing when they could not be written. */
  files?: { storageKey: string; fileNames: string[] };
  /** Another picture has to be copied first. Without this, the event then comes without one. */
  canRetry: boolean;
}

const isPicture = eq(asset.kind, 'picture');

/** The storage key of the picture of an event. The caller has checked the right to it. */
export async function findPictureKey(
  db: NodePgDatabase,
  eventId: string
): Promise<string | undefined> {
  const [found] = await db
    .select({ storageKey: asset.storageKey })
    .from(asset)
    .where(and(eq(asset.eventId, eventId), isPicture));
  return found?.storageKey;
}

/** Takes announced files off the list of those that must go. False when it is too late for that. */
async function useFiles(tx: NodePgDatabase, fileNames: string[]): Promise<boolean> {
  const ours = inArray(fileDeletion.fileName, fileNames);
  const left = await tx
    .select({ fileName: fileDeletion.fileName })
    .from(fileDeletion)
    .where(and(ours, gt(fileDeletion.notBefore, sql`now()`)))
    .for('update');
  if (left.length < fileNames.length) return false;
  await tx.delete(fileDeletion).where(ours);
  return true;
}

async function copyGuests(tx: NodePgDatabase, from: string, to: string): Promise<void> {
  const households = await tx.select().from(household).where(eq(household.eventId, from));
  if (households.length === 0) return;
  const ids = new Map(households.map(({ id }) => [id, randomUUID()]));
  const people = await tx
    .select()
    .from(invitee)
    .where(inArray(invitee.householdId, [...ids.keys()]));
  await tx.insert(household).values(
    households.map((row) => ({
      ...{ id: ids.get(row.id), eventId: to },
      ...takeOver(row, COPYING.household)
    }))
  );
  if (people.length === 0) return;
  await tx.insert(invitee).values(
    people.flatMap((row) => {
      const householdId = ids.get(row.householdId);
      return householdId ? [{ householdId, ...takeOver(row, COPYING.invitee) }] : [];
    })
  );
}

/**
 * Creates a draft from an event, with a host link of its own. All of it or nothing. The event itself
 * does not change, and nobody else changes it in the meantime, so the copy shows one moment of it.
 *
 * `usesFiles` when the files of the picture belong to the copy now. `replaced` when the event has got
 * another picture since its files were copied. `taken` when the token already belongs to a link.
 * `closed` when the event cannot be copied, undefined without the right to it.
 */
export async function copyEvent(
  db: NodePgDatabase,
  { publicId, token, retentionDays }: Right,
  input: CopyInput,
  picture: CopiedPicture
): Promise<{ usesFiles: boolean } | 'replaced' | 'taken' | 'closed' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  try {
    return await db.transaction(async (tx) => {
      const found = await lockHosted(tx, token, publicId);
      if (!found) return undefined;
      if (!may('copy', found.phase)) return 'closed';
      const source = found.event;
      const ofSource = and(eq(asset.eventId, source.id), isPicture);
      const [shown] = await tx.select().from(asset).where(ofSource);
      const isSame = shown?.storageKey === picture.of;
      if (shown && !isSame && picture.canRetry) return 'replaced';

      const values = takeOver(source, COPYING.event);
      const { startsAt } = input;
      const draft = { ...values, startsAt, status: 'draft' as const };
      const { id: eventId } = await createEvent(tx, draft, retentionDays);
      const links = await tx
        .insert(hostLink)
        .values({ eventId, tokenHash: hashToken(input.token) })
        .onConflictDoNothing({ target: hostLink.tokenHash })
        .returning({ id: hostLink.id });
      // Also removes the event, which would have no link.
      if (links.length === 0) tx.rollback();

      const questions = await tx
        .select()
        .from(question)
        .where(eq(question.eventId, source.id))
        .orderBy(asc(question.position));
      if (questions.length > 0) {
        await tx
          .insert(question)
          .values(questions.map((row) => ({ eventId, ...takeOver(row, COPYING.question) })));
      }
      if (input.withGuests) await copyGuests(tx, source.id, eventId);

      const { files } = picture;
      if (!shown || !isSame || !files) return { usesFiles: false };
      if (!(await useFiles(tx, files.fileNames))) return { usesFiles: false };
      const { storageKey } = files;
      await tx.insert(asset).values({ eventId, storageKey, ...takeOver(shown, COPYING.asset) });
      return { usesFiles: true };
    });
  } catch (error) {
    if (error instanceof TransactionRollbackError) return 'taken';
    throw error;
  }
}

/**
 * Finds the event that the token of a form manages. Whoever sends the token could also open it with
 * the link. `isUntouched` until somebody changes it. Undefined when there is no such event yet.
 */
export async function findCopy(db: NodePgDatabase, token: string) {
  const [found] = await db
    .select({
      publicId: event.publicId,
      status: event.status,
      deleteAfter: event.deleteAfter,
      openReplies: event.openReplies,
      isUntouched: sql<boolean>`${event.createdAt} = ${event.updatedAt}`,
      pictures: count(asset.id)
    })
    .from(hostLink)
    .innerJoin(event, eq(event.id, hostLink.eventId))
    .leftJoin(asset, and(eq(asset.eventId, event.id), isPicture))
    .where(validLink(token))
    .groupBy(event.id);
  return found;
}
