import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { TransactionRollbackError } from 'drizzle-orm/errors';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { hashToken } from '../token.ts';
import { may, type Phase } from '#lib/event-rules.ts';
import type { EventInput } from '../event-form.ts';
import { eventState } from '../event-state.ts';
import { readMoment } from './clock.ts';
import {
  createEvent,
  hasPreview,
  isEditable,
  isLate,
  isOpen,
  isPaused,
  isPublicId,
  notExpired,
  phase,
  updateEvent,
  type Changed,
  type Event,
  type NewEvent
} from './events.ts';
import { event, hostLink } from './schema.ts';

/** What a host has to show for a change. */
export interface Right {
  publicId: string;
  token: string;
  retentionDays: number;
}

/** The rights of a host. Every function that takes a token checks it again. */
export const validLink = (token: string) =>
  and(eq(hostLink.tokenHash, hashToken(token)), isNull(hostLink.revokedAt), notExpired);

const startsLater = sql<boolean>`${event.startsAt} > now()`;

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** Finds the event that a host link opens. Undefined when the link is unknown or revoked. */
async function findByToken(db: NodePgDatabase, token: string) {
  const [found] = await db
    .select({
      ...{ event, phase, editable: isEditable, open: isOpen, paused: isPaused, late: isLate },
      startsLater
    })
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
      ...{ event, phase, editable: isEditable, startsLater }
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
  return changeDraft(db, values, token, retentionDays);
}

/**
 * The same for a form that has stored its event before, so this never creates one. Undefined when
 * the token does not belong to a valid link.
 */
export async function changeDraft(
  db: NodePgDatabase,
  values: NewEvent,
  token: string,
  retentionDays: number
): Promise<Event | undefined> {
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
): Promise<Changed | 'past' | undefined> {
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
 *
 * `state` is what the form contained when it was opened. `outdated` when the event says something
 * else now, so that the host sees that first. Not when it says the same as the form, because that
 * is the same form once more. Nothing is written then.
 */
export async function changeHostedEvent(
  db: NodePgDatabase,
  publicId: string,
  token: string,
  input: EventInput,
  of: 'draft' | 'published',
  state: string,
  retentionDays: number
): Promise<Changed | 'published' | 'closed' | 'outdated' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found) return undefined;
    if (of === 'draft' && found.event.status !== 'draft') return 'published';
    if (!may('edit', found.phase)) return 'closed';
    if (eventState(found.event) !== state) {
      if (!saysTheSame(found.event, input)) return 'outdated';
      // The first one may have ended before the picture for chats was made.
      const isDue = found.event.status === 'published' && !(await hasPreview(tx, found.event.id));
      return { ...found.event, previewDue: isDue };
    }
    return updateEvent(tx, found.event.id, input, retentionDays);
  });
}

/** Whether saving the form would change nothing. What it does not contain stays as it is. */
function saysTheSame(stored: Event, input: EventInput): boolean {
  const given = Object.entries(input).filter(([, value]) => value !== undefined);
  const next: Event = { ...stored, ...Object.fromEntries(given) };
  return eventState(next) === eventState(stored);
}

/**
 * Cancels a published event until it starts. Deletes nothing, and guests keep what they were told
 * about the date of deletion. An event that is cancelled already stays as it is, also its message.
 * `over` when the event has started, undefined without the right to it. A draft was never announced,
 * so it counts as `over`, too.
 */
export async function cancelEvent(
  db: NodePgDatabase,
  { publicId, token, retentionDays }: Right,
  message: string | null
): Promise<Changed | 'over' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found) return undefined;
    if (found.event.status === 'cancelled') return found.event;
    if (!may('cancel', found.phase)) return 'over';
    const changes = { status: 'cancelled' as const, cancelMessage: message };
    return updateEvent(tx, found.event.id, changes, retentionDays);
  });
}

/** Whether a cancellation can still be taken back: until the start. */
export const canReinstate = (it: { phase: Phase; startsLater: boolean }): boolean =>
  may('reinstate', it.phase) && it.startsLater;

/**
 * Takes back a cancellation. Everybody who comes or may come needs a confirmation since. An event
 * that takes place already stays as it is. `over` and undefined as above.
 */
export async function reinstateEvent(
  db: NodePgDatabase,
  { publicId, token, retentionDays }: Right
): Promise<Changed | 'over' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found) return undefined;
    if (found.event.status === 'published') return found.event;
    if (!canReinstate(found)) return 'over';
    const reinstatedAt = await readMoment(tx);
    const changes = { status: 'published' as const, cancelMessage: null, reinstatedAt };
    return updateEvent(tx, found.event.id, changes, retentionDays);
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
    if (!may('pause', found.phase)) return 'ended';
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
