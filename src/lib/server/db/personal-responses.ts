import { and, eq, isNull } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { may } from '#lib/event-rules.ts';
import { companionsAllowed } from '#lib/response-rules.ts';
import { stateOfPeople } from '../expected-state.ts';
import { composeResponse, linkPeople, type HouseholdInput } from '../household-response.ts';
import { hashToken } from '../token.ts';
import { invitationFields, isPublicId, visibleToGuests } from './events.ts';
import { atOneMoment } from './one-moment.ts';
import { findHousehold, readPeople, validPersonalLink } from './personal-links.ts';
import {
  addDetails,
  findOwnResponse,
  findStored,
  isSame,
  isStored,
  lockEvent,
  readMembers,
  refuseNew,
  rightNow,
  rowOf,
  settle,
  type Created
} from './responses.ts';
import { event, guestLink, response } from './schema.ts';

// What a personal link gives the right to: the invitation, the names of its own household, and the
// one response that came over such a link. Never another household or another response.

/**
 * Everything that the pages of a household show. Undefined without the right to it, for an address
 * that belongs to another event, and for a draft.
 *
 * `own` is the response over a personal link. `hasOther` says that the host has assigned one to this
 * household. What it says belongs to somebody else, perhaps by mistake.
 */
export async function findPersonal(db: NodePgDatabase, publicId: string, token: string) {
  if (!isPublicId(publicId)) return undefined;
  return atOneMoment(db, async (tx) => {
    const [found] = await tx
      .select({ householdId: guestLink.householdId, event: invitationFields })
      .from(guestLink)
      .innerJoin(event, eq(event.id, guestLink.eventId))
      .where(and(validPersonalLink(token), eq(event.publicId, publicId), visibleToGuests));
    if (!found?.householdId || !may('openPersonally', found.event.phase)) return undefined;
    const { householdId, event: invitation } = found;
    const own = await findOwnResponse(tx, publicId, { personal: token });
    const others = await tx.$count(
      response,
      and(eq(response.householdId, householdId), isNull(response.viaHouseholdId))
    );
    return {
      event: invitation,
      people: await readPeople(tx, householdId),
      own: own && { ...own, members: await readMembers(tx, own.response.id) },
      hasOther: others > 0
    };
  });
}

/**
 * Stores the first response of a household over its personal link. `tokens.answer` belongs to the
 * form and becomes the link of whoever responds first, as in `createResponse`. See there for the
 * results that both have.
 *
 * `answered` when somebody of the household was faster, and nothing of this form is stored. The same
 * when that response says exactly the same, unless it comes from this form. `ended` when the personal
 * link is revoked, `altered` when the household is no longer as the form has shown it, and `nobody`
 * when the form names nobody who comes.
 */
export async function respondPersonally(
  db: NodePgDatabase,
  publicId: string,
  tokens: { personal: string; answer: string },
  sent: HouseholdInput,
  dateOf: string
): Promise<
  | (Created | 'ended' | 'answered' | 'altered' | 'nobody')
  | Awaited<ReturnType<typeof refuseNew>>
  | undefined
> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockEvent(tx, publicId, true);
    if (!found) return 'ended';
    const { id: eventId, deleteAfter } = found;
    // After the lock, so that a link that was revoked in the meantime gives no right.
    const householdId = await findHousehold(tx, eventId, tokens.personal);
    if (!householdId) return 'ended';
    const people = await readPeople(tx, householdId);
    const own = await findStored(tx, eventId, { personal: tokens.personal });
    const stored = await findStored(tx, eventId, tokens.answer);
    const isSameList = stateOfPeople(people) === sent.peopleState;
    const composed = composeResponse({ people }, sent);
    const settled =
      typeof composed === 'object' ? await settle(tx, eventId, composed.input) : undefined;
    if (stored && settled && isSame(stored, settled.input)) return { ...stored, deleteAfter };
    if (own) return 'answered';
    if (!isSameList) return 'altered';
    if (composed === 'crowded' || composed === 'nobody') return composed;
    if (typeof composed === 'string' || !settled) return undefined;
    const maxCompanions = companionsAllowed(found.maxCompanions, people.length);
    const refused = await refuseNew(
      ...([
        tx,
        { ...found, maxCompanions },
        { way: 'respondPersonally', settled, stored, dateOf }
      ] as const)
    );
    if (refused) return refused;
    const { input } = settled;
    const { inviteeId, companions } = linkPeople(input, composed.known);
    const [created] = await tx
      .insert(response)
      .values({
        ...{ ...rowOf(input), eventId, editTokenHash: hashToken(tokens.answer) },
        ...{ householdId, viaHouseholdId: householdId, inviteeId },
        confirmedAt: rightNow
      })
      // The database itself allows each household one of them.
      .onConflictDoNothing()
      .returning({ id: response.id });
    if (!created) return 'answered';
    await addDetails(tx, { id: created.id, eventId }, input, companions);
    return { ...input, id: created.id, deleteAfter };
  });
}

/**
 * Deletes the response of a household, with everything that belongs to it and the link of whoever
 * responded first. Afterwards, the household can respond anew. `gone` when neither the
 * household nor the event has the response with this ID any more, `ended` when the personal link is
 * revoked. Undefined when the response belongs to somebody else, and when the household has responded
 * again since. That response stays.
 */
export async function deletePersonally(
  db: NodePgDatabase,
  publicId: string,
  token: string,
  id: string
): Promise<'deleted' | 'gone' | 'ended' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockEvent(tx, publicId, false);
    const householdId = found && (await findHousehold(tx, found.id, token));
    if (!householdId) return 'ended';
    const ofHousehold = eq(response.viaHouseholdId, householdId);
    const [own] = await tx
      .select({ id: response.id })
      .from(response)
      .where(ofHousehold)
      .for('update');
    if (!own) return (await isStored(tx, publicId, id)) ? undefined : 'gone';
    if (own.id !== id || !may('withdraw', found.phase)) return undefined;
    await tx.delete(response).where(and(ofHousehold, eq(response.id, id)));
    return 'deleted';
  });
}
