import { readConfig } from '#lib/server/config.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { findStoredPreview } from '#lib/server/db/previews.ts';
import { notFound } from '#lib/server/not-found.ts';
import { previewNameOf, readStoredFile } from '#lib/server/picture-files.ts';
import type { RequestHandler } from './$types';

/**
 * The picture that chats show for an invitation. It only reads what is stored: `renewPreview` makes
 * the picture, and never because somebody asks for it. A new picture has a new address.
 */
export const GET: RequestHandler = async ({ params }) => {
  const found = await findStoredPreview(getDatabase(), params.public_id, params.preview);
  if (!found) return notFound();
  const content = await readStoredFile(readConfig().dataDir, previewNameOf(found.storageKey));
  if (!content) return notFound();
  return new Response(content, {
    headers: {
      'content-type': 'image/jpeg',
      'content-length': String(content.length),
      'x-content-type-options': 'nosniff'
    }
  });
};
