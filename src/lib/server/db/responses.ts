import { and, eq, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { hashToken } from '../token.ts';
import { invitationFields, isFull, isOpen, isPublicId, visibleToGuests } from './events.ts';
import { companion, event, response } from './schema.ts';

/** The names of the tables stand in the text, because Drizzle leaves them out here. */
const countCompanions = (isChild: boolean) =>
  sql<number>`(select count(*)::int from companion
    where companion.response_id = response.id and companion.is_child = ${isChild})`;

/** What a guest has responded. Leaves out the hash, so that it never gets near a page. */
export const responseFields = {
  guestName: response.guestName,
  isChild: response.isChild,
  status: response.status,
  note: response.note,
  companionAdults: countCompanions(false),
  companionChildren: countCompanions(true)
};
const fields = { id: response.id, ...responseFields };

export type ResponseInput = Pick<
  typeof response.$inferSelect,
  'guestName' | 'isChild' | 'status' | 'note'
> & { companionAdults: number; companionChildren: number };

/** The rights of a guest: the token belongs to exactly one response. */
const ownResponse = (token: string) => eq(response.editTokenHash, hashToken(token));

/**
 * Finds the event for a new or changed response. A host who cancels or moves the event at the same
 * moment has to wait, or this waits for the host. So the answer is still right when we write.
 * New responses to one event also wait for each other, so that nobody counts too few of them.
 */
async function lockEvent(tx: NodePgDatabase, publicId: string, isNew: boolean) {
  const [found] = await tx
    .select({
      id: event.id,
      open: isOpen,
      maxCompanions: event.maxCompanions,
      deleteAfter: event.deleteAfter
    })
    .from(event)
    .where(and(eq(event.publicId, publicId), visibleToGuests))
    .for(isNew ? 'no key update' : 'share');
  return found;
}

async function findStored(tx: NodePgDatabase, eventId: string, token: string) {
  const [stored] = await tx
    .select(fields)
    .from(response)
    .where(and(ownResponse(token), eq(response.eventId, eventId)));
  return stored;
}

const isSame = (stored: ResponseInput, input: ResponseInput) =>
  stored.guestName === input.guestName &&
  stored.isChild === input.isChild &&
  stored.status === input.status &&
  stored.note === input.note &&
  stored.companionAdults === input.companionAdults &&
  stored.companionChildren === input.companionChildren;

async function addCompanions(tx: NodePgDatabase, responseId: string, input: ResponseInput) {
  const add = (count: number, isChild: boolean) =>
    Array.from({ length: count }, () => ({ responseId, isChild }));
  const all = [...add(input.companionAdults, false), ...add(input.companionChildren, true)];
  if (all.length > 0) await tx.insert(companion).values(all);
}

type Created = ResponseInput & { id: string; deleteAfter: Date };
/** Why a response cannot be stored. */
type Refusal = 'closed' | 'full' | 'crowded';

/**
 * Stores a response. When the same form arrives again, nothing is created or changed. The result is
 * the response that exists already, or `different` if the form contains something else now.
 * `full` when the event has its maximum of responses, `crowded` with more companions than the host
 * allows. Undefined when guests cannot open the event, or when the token belongs to another one.
 */
export async function createResponse(
  db: NodePgDatabase,
  publicId: string,
  token: string,
  input: ResponseInput
): Promise<Created | Refusal | 'different' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockEvent(tx, publicId, true);
    if (!found) return undefined;
    const { id: eventId, deleteAfter } = found;
    const stored = await findStored(tx, eventId, token);
    if (stored && isSame(stored, input)) return { ...stored, deleteAfter };
    if (!found.open) return 'closed';
    // A query of its own: one that waits for the lock still counts what was there before.
    const [size] = await tx.select({ full: isFull }).from(event).where(eq(event.id, eventId));
    if (size?.full) return 'full';
    if (stored) return 'different';
    if (input.companionAdults + input.companionChildren > found.maxCompanions) return 'crowded';
    const [created] = await tx
      .insert(response)
      .values({ ...input, eventId, editTokenHash: hashToken(token) })
      .onConflictDoNothing({ target: response.editTokenHash })
      .returning({ id: response.id });
    if (!created) return undefined;
    await addCompanions(tx, created.id, input);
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

/** Returns the response only if the token belongs to it and it belongs to this event. */
export async function findOwnResponse(db: NodePgDatabase, publicId: string, token: string) {
  if (!isPublicId(publicId)) return undefined;
  const [found] = await db
    .select({ response: fields, event: invitationFields })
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
): Promise<'changed' | 'closed' | 'crowded' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockEvent(tx, publicId, false);
    if (!found) return undefined;
    const stored = await findStored(tx, found.id, token);
    if (stored?.id !== id) return undefined;
    if (!found.open) return 'closed';
    if (input.companionAdults + input.companionChildren > found.maxCompanions) return 'crowded';
    // Comes first: a second change of the same response waits here, before it counts companions.
    await tx.update(response).set(input).where(eq(response.id, id));
    await tx.delete(companion).where(eq(companion.responseId, id));
    await addCompanions(tx, id, input);
    return 'changed';
  });
}

export const countResponses = (db: NodePgDatabase, eventId: string) =>
  db.$count(response, eq(response.eventId, eventId));
