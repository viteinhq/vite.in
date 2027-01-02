import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Household } from '#lib/expected.ts';
import { may, type Phase } from '#lib/event-rules.ts';
import type { Occasion } from '#lib/reminder.ts';
import { stateOfPeople } from '../expected-state.ts';
import { atLimit, MAX_LINKS, stateOfLinks, tokenFor } from '../personal-state.ts';
import { hashToken } from '../token.ts';
import { isPublicId, isUnconfirmed, updateEvent } from './events.ts';
import { changeList, listExpected, type Outcome } from './expected.ts';
import { lockHosted, type Right } from './host-links.ts';
import { atOneMoment } from './one-moment.ts';
import { endPersonalLinks } from './personal-links.ts';
import { event, guestLink, household, response } from './schema.ts';

// What a host does with the personal links of households. Whoever reads has checked the right to it
// with `requireHost`. Whatever changes something checks it again, under the lock of the event.
//
// Only hashes are stored. Whether anybody has passed a link on or opened it, the app does not know.

export interface LinksOfHousehold {
  /** How many links are valid. */
  valid: number;
  /** When the last of them was created. */
  lastAt: Date;
}

/** The valid personal links of an event, by household. Those without one are missing. */
export async function readLinks(
  db: NodePgDatabase,
  eventId: string
): Promise<Map<string, LinksOfHousehold>> {
  const rows = await db
    .select({ id: guestLink.householdId, createdAt: guestLink.createdAt })
    .from(guestLink)
    .where(
      and(
        ...[eq(guestLink.eventId, eventId), isNull(guestLink.revokedAt)],
        isNotNull(guestLink.householdId)
      )
    )
    .orderBy(asc(guestLink.createdAt));
  const links = new Map<string, LinksOfHousehold>();
  for (const { id, createdAt } of rows) {
    if (id) links.set(id, { valid: (links.get(id)?.valid ?? 0) + 1, lastAt: createdAt });
  }
  return links;
}

/** How many personal links have been revoked so far. Those of a household go with it. */
const countRevoked = (db: NodePgDatabase, eventId: string) =>
  db.$count(
    guestLink,
    and(
      ...[eq(guestLink.eventId, eventId), isNotNull(guestLink.householdId)],
      isNotNull(guestLink.revokedAt)
    )
  );

/** The list with its links, both of the same moment. */
export const readListWithLinks = (db: NodePgDatabase, eventId: string) =>
  atOneMoment(db, async (tx) => ({
    households: await listExpected(tx, eventId),
    links: await readLinks(tx, eventId),
    revoked: await countRevoked(tx, eventId)
  }));

/** How many households are on the list, and how many of them have no valid personal link. */
export async function countWithoutLink(db: NodePgDatabase, eventId: string) {
  const [found] = await db
    .select({
      households: sql<number>`count(*)::int`,
      without: sql<number>`(count(*) filter (where not exists (select from guest_link
        where guest_link.household_id = household.id and guest_link.revoked_at is null)))::int`
    })
    .from(household)
    .where(eq(household.eventId, eventId));
  return found ?? { households: 0, without: 0 };
}

/** The responses of a household. `via` is the one that its personal links lead to. */
const readResponses = (db: NodePgDatabase, eventId: string, householdId: string) =>
  db
    .select({
      ...{ id: response.id, guestName: response.guestName, status: response.status },
      via: sql<boolean>`${response.viaHouseholdId} is not null`,
      ...{ unconfirmed: isUnconfirmed, addedByHost: response.addedByHost }
    })
    .from(response)
    .innerJoin(event, eq(event.id, response.eventId))
    .where(and(eq(response.eventId, eventId), eq(response.householdId, householdId)))
    .orderBy(asc(response.createdAt), asc(response.id));

/** Everything about one household that the page about its links shows. */
export const readHouseholdLinks = (db: NodePgDatabase, eventId: string, id: string) =>
  atOneMoment(db, async (tx) => {
    const found = (await listExpected(tx, eventId)).find((it) => it.id === id);
    if (!found) return undefined;
    return {
      people: found.people,
      links: (await readLinks(tx, eventId)).get(id),
      responses: await readResponses(tx, eventId, id)
    };
  });

/**
 * What a personal link can remind a household of. It shows no response but its own one. So
 * `elsewhere` when they have responded in another way, and `settled` when nothing is missing.
 */
export function occasionOf(
  responses: { via: boolean; status: string; unconfirmed: boolean }[]
): Occasion | 'settled' | 'elsewhere' {
  if (responses.length === 0) return 'open';
  const own = responses.find(({ via }) => via);
  if (!own) return 'elsewhere';
  if (own.unconfirmed) return 'unconfirmed';
  return own.status === 'maybe' ? 'maybe' : 'settled';
}

/** Whether somebody with a personal link can do in this phase what the reminder asks for. */
export const canRemindOf = (occasion: Occasion, phase: Phase): boolean =>
  may('remind', phase) &&
  may('link', phase) &&
  may(occasion === 'unconfirmed' ? 'confirm' : 'respondPersonally', phase);

/** Revokes the oldest links of these households, so that there is room for one more. */
async function makeRoom(tx: NodePgDatabase, households: string[]): Promise<void> {
  if (households.length === 0) return;
  await tx.execute(sql`
    update guest_link set revoked_at = clock_timestamp()
    from (
      select id, row_number() over (partition by household_id order by created_at desc, id) as place
      from guest_link
      where revoked_at is null and ${inArray(sql`household_id`, households)}
    ) as valid
    where valid.id = guest_link.id and valid.place >= ${MAX_LINKS}`);
}

/** The links that these tokens belong to, whatever their state and their event. */
const findLinks = (tx: NodePgDatabase, tokens: string[]) =>
  tx
    .select({
      tokenHash: guestLink.tokenHash,
      ...{ householdId: guestLink.householdId, revokedAt: guestLink.revokedAt }
    })
    .from(guestLink)
    .where(inArray(guestLink.tokenHash, tokens.map(hashToken)));

const addLinks = (
  tx: NodePgDatabase,
  eventId: string,
  links: { householdId: string; token: string }[]
) =>
  tx.insert(guestLink).values(
    links.map(({ householdId, token }) => ({
      ...{ eventId, householdId, tokenHash: hashToken(token) },
      // After the lock, so that the order is the one in which they became valid.
      createdAt: sql`clock_timestamp()`
    }))
  );

/**
 * Gives a household one more personal link. `token` belongs to the form. When the same form arrives
 * again, nothing is added, as long as the link is valid. `used` once it no longer is.
 *
 * `outdated` when the names are no longer those that the host has seen, because guests will see them.
 * `gone` when the household is not on the list any more, and `closed` when the state of the event
 * does not allow it. With `reminds`, the link is for a reminder, and `settled` when a personal link
 * leads to nothing that this household still has to do. Undefined without the right to it.
 */
export const createLink = (
  db: NodePgDatabase,
  right: Right,
  id: string,
  token: string,
  { state, reminds }: { state: string | undefined; reminds: boolean }
) =>
  changeList<'created' | 'used' | 'outdated' | 'gone' | 'settled'>(
    ...([db, right, 'link'] as const),
    async ({ tx, eventId, households }) => {
      const found = households.find((it) => it.id === id);
      if (!found) return 'gone';
      const [existing] = await findLinks(tx, [token]);
      if (existing) {
        return existing.householdId === id && !existing.revokedAt ? 'created' : 'used';
      }
      if (state !== stateOfPeople(found.people)) return 'outdated';
      if (reminds) {
        const occasion = occasionOf(await readResponses(tx, eventId, id));
        if (occasion === 'elsewhere' || occasion === 'settled') return 'settled';
      }
      await makeRoom(tx, [id]);
      await addLinks(tx, eventId, [{ householdId: id, token }]);
      return 'written';
    },
    'created'
  );

/** A household with the link that the host passes on to it. */
export interface HouseholdWithToken extends Household {
  token: string;
}

/**
 * Gives every household one more personal link. They follow from `key`, which belongs to the form.
 * When the same form arrives again, nothing is added, and the result contains the same links. `used`
 * when one of them is no longer valid, or when there is another household by now.
 *
 * `outdated` when the list is no longer the one that the host has seen, when other households lose
 * their oldest link by now, or when a link has been revoked since. `empty` without a list. `closed` and undefined as in `createLink`.
 */
export async function createAllLinks(
  db: NodePgDatabase,
  right: Right,
  key: string,
  state: string | undefined
): Promise<Outcome<HouseholdWithToken[] | 'used' | 'outdated' | 'empty'> | undefined> {
  let created: HouseholdWithToken[] = [];
  const outcome = await changeList<'created' | 'used' | 'outdated' | 'empty'>(
    ...([db, right, 'link'] as const),
    async ({ tx, eventId, households }) => {
      if (households.length === 0) return 'empty';
      created = households.map((it) => ({ ...it, token: tokenFor(key, it.id) }));
      const tokens = created.map(({ token }) => token);
      const existing = await findLinks(tx, tokens);
      if (existing.length > 0) {
        const isWhole =
          existing.length === created.length && existing.every(({ revokedAt }) => !revokedAt);
        return isWhole ? 'created' : 'used';
      }
      const retired = atLimit(await readLinks(tx, eventId));
      if (state !== stateOfLinks(households, retired, await countRevoked(tx, eventId)))
        return 'outdated';
      await makeRoom(tx, retired);
      await addLinks(
        tx,
        eventId,
        created.map(({ id, token }) => ({ householdId: id, token }))
      );
      return 'written';
    },
    'created'
  );
  return outcome && { result: outcome.result === 'created' ? created : outcome.result };
}

/**
 * Revokes all personal links of one household, or of the whole event, at once and whatever the state
 * of the event. Twice does no harm. Responses stay, and whoever has responded keeps the own link.
 * `gone` when the household is not on the list any more, undefined without the right to it.
 */
export async function revokeLinks(
  db: NodePgDatabase,
  { publicId, token }: Omit<Right, 'retentionDays'>,
  householdId?: string
): Promise<'revoked' | 'gone' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found || !may('unlink', found.phase)) return undefined;
    const eventId = found.event.id;
    if (householdId !== undefined) {
      const own = and(eq(household.eventId, eventId), eq(household.id, householdId));
      if ((await tx.$count(household, own)) === 0) return 'gone';
    }
    await endPersonalLinks(tx, eventId, householdId === undefined ? undefined : [householdId]);
    return 'revoked';
  });
}

/**
 * Decides whether the open link takes responses, or only shows the invitation. Stored responses stay
 * as they are. Twice changes nothing. `closed` when the state of the event does not allow it, and
 * undefined without the right to it.
 */
export async function setOpenReplies(
  db: NodePgDatabase,
  { publicId, token, retentionDays }: Right,
  openReplies: boolean
): Promise<Outcome<'changed'> | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found) return undefined;
    if (!may('restrict', found.phase)) return { result: 'closed' };
    const { id, status, updatedAt, openReplies: before } = found.event;
    if (before === openReplies) return { result: 'changed' };
    // A draft gets more time with every change.
    if (status === 'draft') {
      return {
        result: 'changed',
        draft: await updateEvent(tx, id, { openReplies }, retentionDays)
      };
    }
    // The file for calendars says when the event was last saved, and does not contain this.
    await tx.update(event).set({ openReplies, updatedAt }).where(eq(event.id, id));
    return { result: 'changed' };
  });
}
