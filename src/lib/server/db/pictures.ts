import { and, eq, inArray, sql } from 'drizzle-orm';
import { TransactionRollbackError } from 'drizzle-orm/errors';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { may } from '#lib/event-rules.ts';
import type { PictureDetails, StoredPicture } from '#lib/picture.ts';
import { isUuid } from '#lib/uuid.ts';
import {
  dropPreview,
  isPublicId,
  notExpired,
  updateEvent,
  visibleToGuests,
  type Changed,
  type Event
} from './events.ts';
import { lockHosted, type Right } from './host-links.ts';
import { asset, event, fileDeletion } from './schema.ts';

const fields = { id: asset.id, alt: asset.alt, focus: asset.focus };
const isPicture = eq(asset.kind, 'picture');

/** Stores that an event has another picture now. The one for chats contains it, so that one goes. */
async function changeSeen(
  tx: NodePgDatabase,
  found: Event,
  retentionDays: number
): Promise<Changed | undefined> {
  const previewDue = await dropPreview(tx, found);
  const updated = await updateEvent(tx, found.id, {}, retentionDays);
  return updated && { ...updated, previewDue };
}

/** The picture of an event, for its host. */
export async function findOwnPicture(
  db: NodePgDatabase,
  eventId: string
): Promise<StoredPicture | undefined> {
  const [found] = await db
    .select(fields)
    .from(asset)
    .where(and(eq(asset.eventId, eventId), isPicture));
  return found;
}

/** The same for guests. Undefined when they cannot open the event. */
export async function findPicture(
  db: NodePgDatabase,
  publicId: string
): Promise<StoredPicture | undefined> {
  if (!isPublicId(publicId)) return undefined;
  const [found] = await db
    .select(fields)
    .from(asset)
    .innerJoin(event, eq(event.id, asset.eventId))
    .where(and(eq(event.publicId, publicId), isPicture, visibleToGuests));
  return found;
}

/** Finds what an address leads to. Only the host may see it while the event is a draft. */
export async function findStoredPicture(db: NodePgDatabase, publicId: string, id: string) {
  if (!isPublicId(publicId) || !isUuid(id)) return undefined;
  const [found] = await db
    .select({ storageKey: asset.storageKey, status: event.status })
    .from(asset)
    .innerJoin(event, eq(event.id, asset.eventId))
    .where(and(eq(event.publicId, publicId), eq(asset.id, id), isPicture, notExpired));
  return found && { storageKey: found.storageKey, isDraft: found.status === 'draft' };
}

/**
 * Puts files on the list of those that must go, before anything writes them. If nothing takes them
 * off again within an hour, they count as left behind.
 */
export async function announceFiles(db: NodePgDatabase, fileNames: string[]): Promise<void> {
  const notBefore = sql`now() + interval '1 hour'`;
  await db.insert(fileDeletion).values(fileNames.map((fileName) => ({ fileName, notBefore })));
}

/** Lets announced files go at once. Changes nothing for those that belong to a picture by now. */
export async function dropFiles(db: NodePgDatabase, fileNames: string[]): Promise<void> {
  await db
    .update(fileDeletion)
    .set({ notBefore: sql`now()` })
    .where(inArray(fileDeletion.fileName, fileNames));
}

/**
 * Gives an event the picture whose files are written, in place of the one before. The files of that
 * one are on the list afterwards, and the new ones no longer are.
 *
 * `closed` when the event can no longer be changed, `late` when the files are already being deleted,
 * undefined without the right to it.
 */
export async function storePicture(
  db: NodePgDatabase,
  { publicId, token, retentionDays }: Right,
  {
    storageKey,
    fileNames,
    alt,
    focus
  }: PictureDetails & { storageKey: string; fileNames: string[] }
): Promise<Changed | 'closed' | 'late' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  try {
    return await db.transaction(async (tx) => {
      const found = await lockHosted(tx, token, publicId);
      if (!found) return undefined;
      if (!may('edit', found.phase)) return 'closed';
      const eventId = found.event.id;
      const kept = await tx
        .delete(fileDeletion)
        .where(inArray(fileDeletion.fileName, fileNames))
        .returning({ fileName: fileDeletion.fileName });
      if (kept.length < fileNames.length) tx.rollback();
      await tx.delete(asset).where(and(eq(asset.eventId, eventId), isPicture));
      await tx.insert(asset).values({ eventId, kind: 'picture', storageKey, alt, focus });
      return changeSeen(tx, found.event, retentionDays);
    });
  } catch (error) {
    if (error instanceof TransactionRollbackError) return 'late';
    throw error;
  }
}

/**
 * Changes what the picture says and shows, without a new upload. `gone` when it is no longer the
 * picture of the event, `closed` and undefined as above.
 */
export async function changePicture(
  db: NodePgDatabase,
  { publicId, token, retentionDays }: Right,
  id: string,
  { alt, focus }: PictureDetails
): Promise<Changed | 'closed' | 'gone' | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found) return undefined;
    if (!may('edit', found.phase)) return 'closed';
    const eventId = found.event.id;
    const isThisOne = and(eq(asset.eventId, eventId), eq(asset.id, id), isPicture);
    const [before] = await tx.select({ focus: asset.focus }).from(asset).where(isThisOne);
    if (!before) return 'gone';
    await tx.update(asset).set({ alt, focus }).where(isThisOne);
    return before.focus === focus
      ? updateEvent(tx, eventId, {}, retentionDays)
      : changeSeen(tx, found.event, retentionDays);
  });
}

/**
 * Removes the picture, also after the event has started or is cancelled. Twice changes nothing, and
 * a picture that has taken its place stays. Undefined without the right to it.
 */
export async function removePicture(
  db: NodePgDatabase,
  { publicId, token, retentionDays }: Right,
  id: string
): Promise<Changed | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found || !may('removePicture', found.phase)) return undefined;
    const eventId = found.event.id;
    const removed = await tx
      .delete(asset)
      .where(and(eq(asset.eventId, eventId), eq(asset.id, id), isPicture))
      .returning({ id: asset.id });
    if (removed.length === 0) return found.event;
    return changeSeen(tx, found.event, retentionDays);
  });
}
