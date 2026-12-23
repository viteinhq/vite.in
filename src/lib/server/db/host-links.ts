import { and, asc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { TransactionRollbackError } from 'drizzle-orm/errors';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { hashToken } from '../token.ts';
import { createEvent, isPublicId, notExpired, type Event, type NewEvent } from './events.ts';
import { responseFields } from './responses.ts';
import { event, hostLink, response } from './schema.ts';

/** The rights of a host. Every function that takes a token checks it again. */
const validLink = (token: string) =>
  and(eq(hostLink.tokenHash, hashToken(token)), isNull(hostLink.revokedAt), notExpired);

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** Finds the event that a host link opens. Undefined when the link is unknown or revoked. */
async function findByToken(db: NodePgDatabase, token: string): Promise<Event | undefined> {
  const [found] = await db
    .select({ event })
    .from(hostLink)
    .innerJoin(event, eq(event.id, hostLink.eventId))
    .where(validLink(token));
  return found?.event;
}

/**
 * Creates an event together with the link of its host. When the same form arrives again, nothing
 * is created or changed, and the result is the event that exists already. Undefined when the
 * token belongs to a link that is no longer valid.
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
  return findByToken(db, token);
}

/** Finds where a host link leads to, and until when. */
export async function findHostLink(db: NodePgDatabase, token: string) {
  const found = await findByToken(db, token);
  return found && { publicId: found.publicId, deleteAfter: found.deleteAfter };
}

/** Returns the event only if the token gives the right to manage exactly this one. */
export async function findHostedEvent(
  db: NodePgDatabase,
  publicId: string,
  token: string
): Promise<Event | undefined> {
  const found = await findByToken(db, token);
  return found?.publicId === publicId ? found : undefined;
}

/** Returns what the host sees of all responses, the oldest one first. */
export function listResponses(db: NodePgDatabase, eventId: string) {
  return db
    .select(responseFields)
    .from(response)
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
