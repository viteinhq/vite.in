import { PICTURE_WIDTHS } from '#lib/picture.ts';
import { hostToken } from '#lib/server/access.ts';
import { readConfig } from '#lib/server/config.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { findHostedEvent } from '#lib/server/db/host-links.ts';
import { findStoredPicture } from '#lib/server/db/pictures.ts';
import { fileNameOf, readStoredFile } from '#lib/server/picture-files.ts';
import type { RequestHandler } from './$types';

/** The same for every reason, and without the language of an event. */
const notFound = () =>
  new Response('Not Found', {
    status: 404,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' }
  });

/**
 * Shows the picture of an invitation, in one of its two widths. SvelteKit answers HEAD with it, too.
 * `headers.ts` adds `no-store`, so that a picture that is removed is gone everywhere.
 */
export const GET: RequestHandler = async (event) => {
  const { public_id: publicId, picture } = event.params;
  const width = PICTURE_WIDTHS.find((width) => String(width) === event.params.width);
  if (!width) return notFound();
  const found = await findStoredPicture(getDatabase(), publicId, picture);
  if (!found) return notFound();
  if (found.isDraft) {
    const token = hostToken(event);
    if (!token || !(await findHostedEvent(getDatabase(), publicId, token))) return notFound();
  }
  const { dataDir } = readConfig();
  const content = await readStoredFile(dataDir, fileNameOf(found.storageKey, width));
  if (!content) return notFound();
  return new Response(content, {
    headers: {
      'content-type': 'image/webp',
      'content-length': String(content.length),
      'x-content-type-options': 'nosniff'
    }
  });
};
