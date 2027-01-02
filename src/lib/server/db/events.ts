import { and, eq, gt, inArray, ne, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { deadlineOf, followStart } from '#lib/deadline.ts';
import { phasesFor, type Action, type Phase } from '#lib/event-rules.ts';
import { formatEventDate, isTimeZone, toLocal } from '#lib/event-time.ts';
import { publicUntil } from '#lib/event.ts';
import { plainTitle } from '../preview-title.ts';
import { readClock, readMoment } from './clock.ts';
import { asset, event, response, type PreviousDetails } from './schema.ts';

const DAY = 24 * 60 * 60 * 1000;
const DRAFT_DAYS = 14;

/** After this moment an event counts as deleted, even if its data is still there. */
export const notExpired = gt(event.deleteAfter, sql`now()`);

/** Guests can open these events. A draft looks like an event that does not exist. */
export const visibleToGuests = and(ne(event.status, 'draft'), notExpired);

/** Where the event stands. The rules of `event-rules.ts` build on it. */
export const phase = sql<Phase>`case
  when ${event.status} <> 'published' then ${event.status}
  when ${event.startsAt} <= now() then 'started'
  when ${event.responsesClosedAt} is not null then 'closed'
  else 'open' end`;

const allows = (action: Action) => sql<boolean>`${inArray(phase, [...phasesFor(action)])}`;

/** True while guests can change their response, and respond unless the host has closed that. */
export const isOpen = allows('change');

/** True while the host can change the event. A draft can always get a new start. */
export const isEditable = allows('edit');

/**
 * True for guests who have not agreed to the date as it is now. The same as `isUnconfirmed` in
 * `confirmation.ts`. Both columns can be empty, and then `greatest` leaves them out.
 */
export const isUnconfirmed = sql<boolean>`(${response.status} <> 'no'
  and coalesce(${response.confirmedAt} <= greatest(${event.rescheduledAt}, ${event.reinstatedAt}), false))`;

/** True while the host takes no more responses, although guests could still respond. */
export const isPaused = sql<boolean>`${event.responsesClosedAt} is not null`;

/** True once a new response is no longer in time. */
export const isLate = sql<boolean>`coalesce(${event.rsvpDeadline} <= now(), false)`;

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
  locale: event.locale,
  theme: event.theme,
  themeVariant: event.themeVariant,
  highlight: event.highlight,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  timezone: event.timezone,
  locationName: event.locationName,
  address: event.address,
  maxCompanions: event.maxCompanions,
  allowMaybe: event.allowMaybe,
  openReplies: event.openReplies,
  rsvpDate: event.rsvpDate,
  silenceMeans: event.silenceMeans,
  previousDetails: event.previousDetails,
  detailsChangedAt: event.detailsChangedAt,
  rescheduledAt: event.rescheduledAt,
  reinstatedAt: event.reinstatedAt,
  cancelMessage: event.cancelMessage,
  phase,
  late: isLate,
  paused: isPaused,
  deleteAfter: event.deleteAfter,
  open: isOpen,
  full: isFull
};

export type Event = typeof event.$inferSelect;
type Managed =
  | ('id' | 'publicId' | 'rsvpDeadline' | 'deleteAfter' | 'createdAt' | 'updatedAt')
  | ('previousDetails' | 'detailsChangedAt' | 'rescheduledAt' | 'reinstatedAt' | 'cancelMessage')
  | 'calendarSequence';
export type NewEvent = Omit<typeof event.$inferInsert, Managed>;
/** `previewDue` when the event has no picture for chats and needs one. */
export type Changed = Event & { previewDue?: boolean };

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

/**
 * What belongs to the chosen day of the deadline. It never lies after the start, and without it,
 * silence means nothing.
 */
function deadline({
  rsvpDate,
  silenceMeans,
  startsAt,
  timezone
}: Pick<Event, 'rsvpDate' | 'silenceMeans' | 'startsAt' | 'timezone'>) {
  if (!rsvpDate) return { rsvpDate: null, rsvpDeadline: null, silenceMeans: 'open' as const };
  const dayOfStart = toLocal(startsAt, timezone).date;
  const day = rsvpDate > dayOfStart ? dayOfStart : rsvpDate;
  return { rsvpDate: day, rsvpDeadline: deadlineOf(day, startsAt, timezone), silenceMeans };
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
  const { status = 'draft', startsAt, endsAt = null, timezone } = values;
  const { rsvpDate = null, silenceMeans = 'open' } = values;
  const [created] = await db
    .insert(event)
    .values({
      ...values,
      ...deadline({ rsvpDate, silenceMeans, startsAt, timezone }),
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

/** What a file for calendars says about an event. Undefined for drafts and expired events. */
export async function findCalendarEntry(db: NodePgDatabase, publicId: string) {
  if (!isPublicId(publicId)) return undefined;
  const [found] = await db
    .select({
      publicId: event.publicId,
      title: event.title,
      hostName: event.hostName,
      locale: event.locale,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      locationName: event.locationName,
      address: event.address,
      status: event.status,
      calendarSequence: event.calendarSequence,
      updatedAt: event.updatedAt
    })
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

/** Everything about an event that its picture for chats shows, except the picture of the host. */
export const seenInPreview = ({
  title,
  theme,
  themeVariant,
  locale,
  startsAt,
  timezone
}: Pick<Event, 'title' | 'theme' | 'themeVariant' | 'locale' | 'startsAt' | 'timezone'>): string =>
  JSON.stringify([
    plainTitle(title),
    theme,
    themeVariant,
    locale,
    formatEventDate(startsAt, timezone, 'en')
  ]);

/**
 * Removes the picture for chats together with the change that makes it outdated. So one that exists
 * shows the event as it is, as long as every change goes through here. A version of the app from
 * before these pictures does not know them and leaves them as they are. Its file is on the list of `file_deletion` afterwards. Returns
 * whether the event needs a new one: a draft has none.
 */
export async function dropPreview(
  tx: NodePgDatabase,
  { id, status }: Pick<Event, 'id' | 'status'>
): Promise<boolean> {
  await tx.delete(asset).where(and(eq(asset.eventId, id), eq(asset.kind, 'preview')));
  return status !== 'draft';
}

export const hasPreview = async (tx: NodePgDatabase, eventId: string) =>
  (await tx.$count(asset, and(eq(asset.eventId, eventId), eq(asset.kind, 'preview')))) > 0;

/** What guests have to know when it changes. */
const importantDetails = (it: Event): PreviousDetails => ({
  startsAt: it.startsAt.toISOString(),
  endsAt: it.endsAt?.toISOString() ?? null,
  timezone: it.timezone,
  locationName: it.locationName,
  address: it.address
});

/**
 * What is left of an important change, a cancellation or its withdrawal. Nothing for a draft, because
 * nobody has seen it. Each of them makes a new version of the entry in calendars, and nothing else
 * does.
 */
async function traces(tx: NodePgDatabase, before: Event, after: Event) {
  if (before.status === 'draft') return {};
  const previousDetails = importantDetails(before);
  const isSame = JSON.stringify(previousDetails) === JSON.stringify(importantDetails(after));
  if (isSame && before.status === after.status) return {};
  const calendarSequence = before.calendarSequence + 1;
  if (isSame) return { calendarSequence };
  const now = await readMoment(tx);
  const isMoved = after.startsAt.getTime() !== before.startsAt.getTime();
  return {
    ...{ calendarSequence, previousDetails, detailsChangedAt: now },
    ...(isMoved && { rescheduledAt: now })
  };
}

type Changeable = Partial<NewEvent> & Partial<Pick<Event, 'cancelMessage' | 'reinstatedAt'>>;

/** Returns undefined when the event does not exist. */
export async function updateEvent(
  db: NodePgDatabase,
  id: string,
  changes: Changeable,
  retentionDays: number
): Promise<Changed | undefined> {
  if (changes.timezone !== undefined) checkTimeZone(changes.timezone);
  return db.transaction(async (tx) => {
    // The lock keeps two simultaneous changes from calculating with outdated dates.
    const [before] = await tx.select().from(event).where(eq(event.id, id)).for('update');
    if (!before) return undefined;

    const now = await readClock(tx);
    const { startsAt = before.startsAt, timezone = before.timezone } = changes;
    const { silenceMeans = before.silenceMeans } = changes;
    // Whoever names a deadline has decided about it. Without one, the stored one follows the start.
    const rsvpDate =
      changes.rsvpDate === undefined && before.rsvpDate
        ? followStart(before.rsvpDate, before, { startsAt, timezone })
        : (changes.rsvpDate ?? null);
    const [after] = await tx
      .update(event)
      .set({
        ...changes,
        ...deadline({ rsvpDate, silenceMeans, startsAt, timezone }),
        updatedAt: now
      })
      .where(eq(event.id, id))
      .returning();
    if (!after) return undefined;
    const isNew = before.status === 'draft' || seenInPreview(before) !== seenInPreview(after);
    // One that is missing, for whatever reason, is made up for with every change until the start.
    const previewDue = isNew
      ? await dropPreview(tx, after)
      : after.status === 'published' && after.startsAt > now && !(await hasPreview(tx, id));

    // Guests were told when their data is deleted. Only a new date may change that, and publishing.
    // A corrected title or a cancellation does not, also when the operator has changed
    // RETENTION_DAYS since.
    const keep =
      after.status !== 'draft' &&
      before.status !== 'draft' &&
      after.startsAt.getTime() === before.startsAt.getTime() &&
      after.endsAt?.getTime() === before.endsAt?.getTime();
    const [updated] = await tx
      .update(event)
      .set({
        ...(await traces(tx, before, after)),
        ...(!keep && { deleteAfter: deleteAfter(after, retentionDays, now) }),
        updatedAt: now
      })
      .where(eq(event.id, id))
      .returning();
    return updated && { ...updated, previewDue };
  });
}
