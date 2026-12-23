import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { isTimeZone } from '#lib/event-time.ts';
import { event } from './schema.ts';

const DAY = 24 * 60 * 60 * 1000;
const DRAFT_DAYS = 14;

type Event = typeof event.$inferSelect;
type Managed = 'id' | 'publicId' | 'deleteAfter' | 'createdAt' | 'updatedAt';
export type NewEvent = Omit<typeof event.$inferInsert, Managed>;

function deleteAfter(
  { status, startsAt, endsAt }: Pick<Event, 'status' | 'startsAt' | 'endsAt'>,
  retentionDays: number,
  changedAt: Date
): Date {
  return status === 'draft'
    ? new Date(changedAt.getTime() + DRAFT_DAYS * DAY)
    : new Date((endsAt ?? startsAt).getTime() + retentionDays * DAY);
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
  const now = new Date();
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

/** Returns undefined when the event does not exist. */
export async function findEventLocale(
  db: NodePgDatabase,
  publicId: string
): Promise<string | undefined> {
  const [found] = await db
    .select({ locale: event.locale })
    .from(event)
    .where(eq(event.publicId, publicId));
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

    const now = new Date();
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
