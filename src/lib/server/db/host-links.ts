import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { TransactionRollbackError } from 'drizzle-orm/errors';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { hashToken } from '../token.ts';
import type { EventInput } from '../event-form.ts';
import {
  createEvent,
  isEditable,
  isLate,
  isOpen,
  isPaused,
  isPublicId,
  notExpired,
  updateEvent,
  type Event,
  type NewEvent
} from './events.ts';
import { responseFields } from './responses.ts';
import { event, hostLink, response } from './schema.ts';

/** The rights of a host. Every function that takes a token checks it again. */
const validLink = (token: string) =>
  and(eq(hostLink.tokenHash, hashToken(token)), isNull(hostLink.revokedAt), notExpired);

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** Finds the event that a host link opens. Undefined when the link is unknown or revoked. */
async function findByToken(db: NodePgDatabase, token: string) {
  const [found] = await db
    .select({ event, editable: isEditable, open: isOpen, paused: isPaused, late: isLate })
    .from(hostLink)
    .innerJoin(event, eq(event.id, hostLink.eventId))
    .where(validLink(token));
  if (!found) return undefined;
  const { event: all, ...state } = found;
  return { ...all, ...state };
}

/**
 * Finds the event that a host link manages and keeps it from changing until the end of the
 * transaction. So publishing, editing and an old form never overlap, and each of them sees what the
 * one before has done.
 */
export async function lockHosted(tx: NodePgDatabase, token: string, publicId?: string) {
  const ofLink = tx
    .select({ id: hostLink.eventId })
    .from(hostLink)
    .where(eq(hostLink.tokenHash, hashToken(token)));
  await tx.select({ id: event.id }).from(event).where(inArray(event.id, ofLink)).for('update');
  // A query of its own: one that waits for the lock could still see a link that was valid before.
  const [found] = await tx
    .select({
      event,
      editable: isEditable,
      startsLater: sql<boolean>`${event.startsAt} > now()`
    })
    .from(hostLink)
    .innerJoin(event, eq(event.id, hostLink.eventId))
    .where(
      and(validLink(token), publicId === undefined ? undefined : eq(event.publicId, publicId))
    );
  return found;
}

/**
 * Creates an event together with the link of its host. When the same form arrives again, nothing
 * new is created. A draft takes over what the form contains now. Any other event stays as it is, and
 * the result shows its status. Undefined when the token belongs to a link that is no longer valid.
 */
export async function createEventWithHostLink(
  db: NodePgDatabase,
  values: NewEvent,
  token: string,
  retentionDays: number
): Promise<Event | undefined> {
  try {
    return await db.transaction(async (tx) => {
      const created = await createEvent(tx, values, retentionDays);
      // Waits for a second request with the same token, until it is stored or has failed.
      const links = await tx
        .insert(hostLink)
        .values({ eventId: created.id, tokenHash: hashToken(token) })
        .onConflictDoNothing({ target: hostLink.tokenHash })
        .returning({ id: hostLink.id });
      // Also removes the event, which would have no link.
      if (links.length === 0) tx.rollback();
      return created;
    });
  } catch (error) {
    if (!(error instanceof TransactionRollbackError)) throw error;
  }
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token);
    if (found?.event.status !== 'draft') return found?.event;
    // Only `publishEvent` publishes a draft.
    return updateEvent(tx, found.event.id, { ...values, status: 'draft' }, retentionDays);
  });
}

/**
 * Publishes a draft. An event that is published already stays as it is, so sending the form twice
 * changes nothing. `past` when the event would have started, undefined without the right to it.
 */
export async function publishEvent(
  db: NodePgDatabase,
  publicId: string,
  token: string,
  retentionDays: number
): Promise<Event | 'past' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (found?.event.status !== 'draft') return found?.event;
    if (!found.startsLater) return 'past';
    return updateEvent(tx, found.event.id, { status: 'published' }, retentionDays);
  });
}

/**
 * Changes a draft, or a published event until it starts. `of` is what the form was opened for:
 * a form for the draft changes nothing once the event is published, and the result is `published`.
 * `closed` when the event can no longer be changed, undefined without the right to it.
 */
export async function changeHostedEvent(
  db: NodePgDatabase,
  publicId: string,
  token: string,
  input: EventInput,
  of: 'draft' | 'published',
  retentionDays: number
): Promise<Event | 'published' | 'closed' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found) return undefined;
    if (of === 'draft' && found.event.status !== 'draft') return 'published';
    if (!found.editable) return 'closed';
    return updateEvent(tx, found.event.id, input, retentionDays);
  });
}

/**
 * Closes the responses of a published event until it starts, or opens them again. Twice changes
 * nothing. `ended` when guests cannot respond anyway, undefined without the right to it.
 */
export async function pauseResponses(
  db: NodePgDatabase,
  publicId: string,
  token: string,
  paused: boolean
): Promise<'changed' | 'ended' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found) return undefined;
    if (found.event.status !== 'published' || !found.startsLater) return 'ended';
    const isAlready = (found.event.responsesClosedAt !== null) === paused;
    if (isAlready) return 'changed';
    await tx
      .update(event)
      .set({ responsesClosedAt: paused ? sql`now()` : null })
      .where(eq(event.id, found.event.id));
    return 'changed';
  });
}

/** Finds where a host link leads to, and until when. */
export async function findHostLink(db: NodePgDatabase, token: string) {
  const found = await findByToken(db, token);
  if (!found) return undefined;
  const { publicId, deleteAfter, status } = found;
  return { publicId, deleteAfter, status };
}

/** Returns the event only if the token gives the right to manage exactly this one. */
export async function findHostedEvent(db: NodePgDatabase, publicId: string, token: string) {
  const found = await findByToken(db, token);
  return found?.publicId === publicId ? found : undefined;
}

/** Returns what the host sees of all responses, the oldest one first. */
export function listResponses(db: NodePgDatabase, eventId: string) {
  return db
    .select({
      ...responseFields,
      /** The guest has decided after the deadline that applies today. */
      late: sql<boolean>`coalesce(${response.guestStatusAt} >= ${event.rsvpDeadline}, false)`
    })
    .from(response)
    .innerJoin(event, eq(event.id, response.eventId))
    .where(eq(response.eventId, eventId))
    .orderBy(asc(response.createdAt), asc(response.id));
}

/**
 * Deletes an event with everything that belongs to it, if the token gives the right to manage
 * exactly this one. False if not, also when the event is already deleted.
 */
export async function deleteHostedEvent(
  db: NodePgDatabase,
  publicId: string,
  token: string
): Promise<boolean> {
  if (!isPublicId(publicId)) return false;
  const hosted = db
    .select({ id: hostLink.eventId })
    .from(hostLink)
    .innerJoin(event, eq(event.id, hostLink.eventId))
    .where(validLink(token));
  const deleted = await db
    .delete(event)
    .where(and(eq(event.publicId, publicId), inArray(event.id, hosted)))
    .returning({ id: event.id });
  return deleted.length > 0;
}

/**
 * Revokes one link of an event. The last valid one stays, because nobody could manage the event
 * without it. Call it only for an event that `findHostedEvent` has returned.
 */
export async function revokeHostLink(
  db: NodePgDatabase,
  eventId: string,
  linkId: string
): Promise<'revoked' | 'last' | 'unknown'> {
  if (!UUID.test(linkId)) return 'unknown';
  return db.transaction(async (tx) => {
    // The lock lets only one request at a time decide which link is the last one.
    await tx.select({ id: event.id }).from(event).where(eq(event.id, eventId)).for('update');
    const ofEvent = eq(hostLink.eventId, eventId);
    const [link] = await tx
      .select({ revokedAt: hostLink.revokedAt })
      .from(hostLink)
      .where(and(ofEvent, eq(hostLink.id, linkId)));
    if (!link) return 'unknown';
    if (link.revokedAt) return 'revoked';

    const others = await tx
      .select({ id: hostLink.id })
      .from(hostLink)
      .where(and(ofEvent, ne(hostLink.id, linkId), isNull(hostLink.revokedAt)))
      .limit(1);
    if (others.length === 0) return 'last';
    await tx.update(hostLink).set({ revokedAt: new Date() }).where(eq(hostLink.id, linkId));
    return 'revoked';
  });
}
