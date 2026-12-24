import { and, eq, gt, ne, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { isTimeZone } from '#lib/event-time.ts';
import { publicUntil } from '#lib/event.ts';
import { readClock } from './clock.ts';
import { event } from './schema.ts';

const DAY = 24 * 60 * 60 * 1000;
const DRAFT_DAYS = 14;

/** After this moment an event counts as deleted, even if its data is still there. */
export const notExpired = gt(event.deleteAfter, sql`now()`);

/** Guests can open these events. A draft looks like an event that does not exist. */
export const visibleToGuests = and(ne(event.status, 'draft'), notExpired);

/** True while guests can respond and change their response. */
export const isOpen = sql<boolean>`${event.status} = 'published' and ${event.startsAt} > now()`;

/** True while the host can change the event. A draft can always get a new start. */
export const isEditable = sql<boolean>`${event.status} = 'draft'
  or (${event.status} = 'published' and ${event.startsAt} > now())`;

/** The most responses that one event takes. */
export const MAX_RESPONSES = 500;

/** Names the tables in the text, because Drizzle leaves them out here. */
export const isFull = sql<boolean>`(select count(*) from response
  where response.event_id = event.id) >= ${MAX_RESPONSES}`;

/** What everybody with the public ID may see, and until when. */
export const invitationFields = {
  title: event.title,
  hostName: event.hostName,
  description: event.description,
  theme: event.theme,
  themeVariant: event.themeVariant,
  highlight: event.highlight,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  timezone: event.timezone,
  locationName: event.locationName,
  address: event.address,
  maxCompanions: event.maxCompanions,
  deleteAfter: event.deleteAfter,
  open: isOpen,
  full: isFull
};

export type Event = typeof event.$inferSelect;
type Managed = 'id' | 'publicId' | 'deleteAfter' | 'createdAt' | 'updatedAt';
export type NewEvent = Omit<typeof event.$inferInsert, Managed>;

/** Everything else can only be a wrong address. Postgres would reject some of it with an error. */
export const isPublicId = (value: string) => /^[\w-]+$/.test(value);

function deleteAfter(
  { status, startsAt, endsAt }: Pick<Event, 'status' | 'startsAt' | 'endsAt'>,
  retentionDays: number,
  changedAt: Date
): Date {
  return status === 'draft'
    ? new Date(changedAt.getTime() + DRAFT_DAYS * DAY)
    : publicUntil({ startsAt, endsAt }, retentionDays);
}

/** An unknown time zone could be stored, but no page could show the event any more. */
function checkTimeZone(timeZone: string): void {
  if (!isTimeZone(timeZone)) throw new Error('The time zone is not a known IANA name');
}

export async function createEvent(
  db: NodePgDatabase,
  values: NewEvent,
  retentionDays: number
): Promise<Event> {
  checkTimeZone(values.timezone);
  const now = await readClock(db);
  const { status = 'draft', startsAt, endsAt = null } = values;
  const [created] = await db
    .insert(event)
    .values({
      ...values,
      deleteAfter: deleteAfter({ status, startsAt, endsAt }, retentionDays, now),
      createdAt: now,
      updatedAt: now
    })
    .returning();
  if (!created) throw new Error('The event was not created');
  return created;
}

/** Finds an event for its guests. Undefined for drafts and expired events. */
export async function findInvitation(db: NodePgDatabase, publicId: string) {
  if (!isPublicId(publicId)) return undefined;
  const [found] = await db
    .select(invitationFields)
    .from(event)
    .where(and(eq(event.publicId, publicId), visibleToGuests));
  return found;
}

/** Returns undefined when guests cannot open the event, so that its language does not reveal it. */
export async function findEventLocale(
  db: NodePgDatabase,
  publicId: string
): Promise<string | undefined> {
  if (!isPublicId(publicId)) return undefined;
  const [found] = await db
    .select({ locale: event.locale })
    .from(event)
    .where(and(eq(event.publicId, publicId), visibleToGuests));
  return found?.locale;
}

/** Returns undefined when the event does not exist. */
export async function updateEvent(
  db: NodePgDatabase,
  id: string,
  changes: Partial<NewEvent>,
  retentionDays: number
): Promise<Event | undefined> {
  if (changes.timezone !== undefined) checkTimeZone(changes.timezone);
  return db.transaction(async (tx) => {
    // The lock keeps two simultaneous changes from calculating with outdated dates.
    const [before] = await tx.select().from(event).where(eq(event.id, id)).for('update');
    if (!before) return undefined;

    const now = await readClock(tx);
    const [after] = await tx
      .update(event)
      .set({ ...changes, updatedAt: now })
      .where(eq(event.id, id))
      .returning();
    if (!after) return undefined;

    // Guests were told when their data is deleted. Only a new date or status may change that,
    // not a corrected title after the operator has changed RETENTION_DAYS.
    const keep =
      after.status !== 'draft' &&
      after.status === before.status &&
      after.startsAt.getTime() === before.startsAt.getTime() &&
      after.endsAt?.getTime() === before.endsAt?.getTime();
    if (keep) return after;

    const [updated] = await tx
      .update(event)
      .set({ deleteAfter: deleteAfter(after, retentionDays, now), updatedAt: now })
      .where(eq(event.id, id))
      .returning();
    return updated;
  });
}
