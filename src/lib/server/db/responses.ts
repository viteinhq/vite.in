import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { hashToken } from '../token.ts';
import { isOpen, isPublicId, visibleToGuests } from './events.ts';
import { event, response } from './schema.ts';

export type ResponseInput = Pick<typeof response.$inferSelect, 'guestName' | 'status' | 'note'>;

// Leaves out the hash, so that it never gets near a page.
const fields = {
  id: response.id,
  guestName: response.guestName,
  status: response.status,
  note: response.note
};

/** The rights of a guest: the token belongs to exactly one response. */
const ownResponse = (token: string) => eq(response.editTokenHash, hashToken(token));

/**
 * Finds the event for a new or changed response. A host who cancels or moves the event at the same
 * moment has to wait, or this waits for the host. So the answer is still right when we write.
 */
async function lockEvent(tx: NodePgDatabase, publicId: string) {
  const [found] = await tx
    .select({ id: event.id, open: isOpen, deleteAfter: event.deleteAfter })
    .from(event)
    .where(and(eq(event.publicId, publicId), visibleToGuests))
    .for('share');
  return found;
}

/**
 * Stores a response. When the same form arrives again, nothing is created or changed. The result is
 * the response that exists already, or `different` if the form contains something else now.
 * Undefined when guests cannot open the event, or when the token belongs to another one.
 */
export async function createResponse(
  db: NodePgDatabase,
  publicId: string,
  token: string,
  input: ResponseInput
): Promise<
  (ResponseInput & { id: string; deleteAfter: Date }) | 'closed' | 'different' | undefined
> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockEvent(tx, publicId);
    if (!found) return undefined;
    if (found.open) {
      // Waits for a second request with the same token, until it is stored or has failed.
      await tx
        .insert(response)
        .values({ ...input, eventId: found.id, editTokenHash: hashToken(token) })
        .onConflictDoNothing({ target: response.editTokenHash });
    }
    const [stored] = await tx
      .select(fields)
      .from(response)
      .where(and(ownResponse(token), eq(response.eventId, found.id)));
    const isSame =
      stored?.guestName === input.guestName &&
      stored.status === input.status &&
      stored.note === input.note;
    if (isSame) return { ...stored, deleteAfter: found.deleteAfter };
    if (!found.open) return 'closed';
    return stored && 'different';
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

/** Returns the response only if the token belongs to it and it belongs to this event. */
export async function findOwnResponse(db: NodePgDatabase, publicId: string, token: string) {
  if (!isPublicId(publicId)) return undefined;
  const [found] = await db
    .select({ ...fields, title: event.title, open: isOpen, deleteAfter: event.deleteAfter })
    .from(response)
    .innerJoin(event, eq(event.id, response.eventId))
    .where(and(ownResponse(token), eq(event.publicId, publicId), visibleToGuests));
  return found;
}

/**
 * Changes the response that belongs to the token. The ID only makes sure that it is still the one
 * the guest has seen, because another tab may have opened another response in the meantime.
 */
export async function changeResponse(
  db: NodePgDatabase,
  publicId: string,
  token: string,
  id: string,
  input: ResponseInput
): Promise<'changed' | 'closed' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockEvent(tx, publicId);
    if (!found) return undefined;
    const [stored] = await tx
      .select(fields)
      .from(response)
      .where(and(ownResponse(token), eq(response.eventId, found.id)));
    if (stored?.id !== id) return undefined;
    if (!found.open) return 'closed';
    await tx.update(response).set(input).where(eq(response.id, id));
    return 'changed';
  });
}
