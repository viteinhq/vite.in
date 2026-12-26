import { and, eq, isNull } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { alias } from 'drizzle-orm/pg-core';
import { isUuid } from '#lib/uuid.ts';
import { isPublicId, seenInPreview, visibleToGuests } from './events.ts';
import { asset, event, fileDeletion } from './schema.ts';

// The pictures that chats show for an invitation. Every change that is visible in one
// removes it, see `dropPreview` in `events.ts`, except those by an older version of the app.

const isPreview = eq(asset.kind, 'preview');
const picture = alias(asset, 'picture');

/**
 * What the picture for chats shows. Nothing about the place and nothing of the description.
 * Undefined when guests cannot open the event, or when it has a picture already.
 */
export async function findPreviewSource(db: NodePgDatabase, eventId: string) {
  const [found] = await db
    .select({
      title: event.title,
      theme: event.theme,
      themeVariant: event.themeVariant,
      locale: event.locale,
      startsAt: event.startsAt,
      timezone: event.timezone,
      /** The host's own picture, if there is one. */
      storageKey: picture.storageKey,
      focus: picture.focus
    })
    .from(event)
    .leftJoin(asset, and(eq(asset.eventId, event.id), isPreview))
    .leftJoin(picture, and(eq(picture.eventId, event.id), eq(picture.kind, 'picture')))
    .where(and(eq(event.id, eventId), visibleToGuests, isNull(asset.id)));
  return found;
}
export type PreviewSource = NonNullable<Awaited<ReturnType<typeof findPreviewSource>>>;

const contentOf = (source: PreviewSource) =>
  JSON.stringify([seenInPreview(source), source.storageKey, source.focus]);

/**
 * Gives an event the picture whose file is written, if it still shows the event as it is. `changed`
 * when it does not, when there is another one by now, or when the file is already being deleted.
 */
export async function storePreview(
  db: NodePgDatabase,
  eventId: string,
  made: PreviewSource,
  { storageKey, fileName }: { storageKey: string; fileName: string }
): Promise<'stored' | 'changed'> {
  return db.transaction(async (tx) => {
    // Every change of an event takes the same lock.
    await tx.select({ id: event.id }).from(event).where(eq(event.id, eventId)).for('update');
    const now = await findPreviewSource(tx, eventId);
    if (!now || contentOf(now) !== contentOf(made)) return 'changed';
    const kept = await tx
      .delete(fileDeletion)
      .where(eq(fileDeletion.fileName, fileName))
      .returning({ fileName: fileDeletion.fileName });
    if (kept.length === 0) return 'changed';
    await tx.insert(asset).values({ eventId, kind: 'preview', storageKey });
    return 'stored';
  });
}

/** The picture for chats of an event. Undefined when guests cannot open it, or it has none. */
export async function findPreview(
  db: NodePgDatabase,
  publicId: string
): Promise<{ id: string } | undefined> {
  if (!isPublicId(publicId)) return undefined;
  const [found] = await db
    .select({ id: asset.id })
    .from(asset)
    .innerJoin(event, eq(event.id, asset.eventId))
    .where(and(eq(event.publicId, publicId), isPreview, visibleToGuests));
  return found;
}

/** Finds what the address of such a picture leads to. */
export async function findStoredPreview(
  db: NodePgDatabase,
  publicId: string,
  id: string
): Promise<{ storageKey: string } | undefined> {
  if (!isPublicId(publicId) || !isUuid(id)) return undefined;
  const [found] = await db
    .select({ storageKey: asset.storageKey })
    .from(asset)
    .innerJoin(event, eq(event.id, asset.eventId))
    .where(and(eq(event.publicId, publicId), eq(asset.id, id), isPreview, visibleToGuests));
  return found;
}
