import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { StoredPerson } from '#lib/expected.ts';
import { hashToken } from '../token.ts';
import { visibleToGuests } from './events.ts';
import { event, guestLink, invitee, response } from './schema.ts';

// The secret link of a household, as far as the pages of guests need it. What the host does with
// these links stands in `guest-links.ts`. Nothing here reads more of the list than one household.

/** The rights of a personal link. Every function that takes its token checks it again. */
export const validPersonalLink = (token: string) =>
  and(
    ...[eq(guestLink.tokenHash, hashToken(token)), isNull(guestLink.revokedAt)],
    isNotNull(guestLink.householdId)
  );

/** The household that a personal link belongs to, as a part of another query. Empty without a right. */
export const householdOf = (token: string) =>
  sql`(select ${guestLink.householdId} from ${guestLink} where ${validPersonalLink(token)})`;

/** Finds where a personal link leads to, and until when. Changes nothing, so nobody notices it. */
export async function findPersonalLink(db: NodePgDatabase, token: string) {
  const [found] = await db
    .select({ publicId: event.publicId, deleteAfter: event.deleteAfter })
    .from(guestLink)
    .innerJoin(event, eq(event.id, guestLink.eventId))
    .where(and(validPersonalLink(token), visibleToGuests));
  return found;
}

/** The household that a link of this event leads to. Undefined once it is revoked. */
export async function findHousehold(
  tx: NodePgDatabase,
  eventId: string,
  token: string
): Promise<string | undefined> {
  const [found] = await tx
    .select({ id: guestLink.householdId })
    .from(guestLink)
    .where(and(validPersonalLink(token), eq(guestLink.eventId, eventId)));
  return found?.id ?? undefined;
}

/** The people of one household, in their order. */
export const readPeople = (tx: NodePgDatabase, householdId: string): Promise<StoredPerson[]> =>
  tx
    .select({ id: invitee.id, name: invitee.name, isChild: invitee.isChild })
    .from(invitee)
    .where(eq(invitee.householdId, householdId))
    .orderBy(asc(invitee.position));

/** How many people a household has. */
export const countHousehold = (tx: NodePgDatabase, householdId: string): Promise<number> =>
  tx.$count(invitee, eq(invitee.householdId, householdId));

/**
 * Revokes the personal links of these households, or of all. The responses stay with their
 * household, but no personal link leads to them any more. So a new one begins another response, and
 * whoever has responded keeps the own link. The caller holds the lock of the event.
 */
export async function endPersonalLinks(
  tx: NodePgDatabase,
  eventId: string,
  households?: string[]
): Promise<void> {
  await tx
    .update(guestLink)
    .set({ revokedAt: sql`clock_timestamp()` })
    .where(
      and(
        ...[eq(guestLink.eventId, eventId), isNotNull(guestLink.householdId)],
        ...[isNull(guestLink.revokedAt), households && inArray(guestLink.householdId, households)]
      )
    );
  await tx
    .update(response)
    // Guests must not notice it, so the response itself does not count as changed.
    .set({ viaHouseholdId: null, updatedAt: sql`${response.updatedAt}` })
    .where(
      and(
        ...[eq(response.eventId, eventId), isNotNull(response.viaHouseholdId)],
        households && inArray(response.viaHouseholdId, households)
      )
    );
}
