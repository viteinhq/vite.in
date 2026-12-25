import { m } from '#lib/paraglide/messages.js';
import { getDatabase } from '#lib/server/db/client.ts';
import { readEverything } from '#lib/server/db/guests.ts';
import { guestFile } from '#lib/server/guest-export.ts';
import { requirePublished } from '#lib/server/host-page.ts';
import { takeTurns } from '#lib/server/turns.ts';
import type { RequestHandler } from './$types';

/** A file can have ten megabytes. */
const inTurn = takeTurns();

/** All guests as a file. Its name says nothing about the event, because others may see it. */
export const GET: RequestHandler = async (event) => {
  const { hosted } = await requirePublished(event);
  const file = await inTurn(async () => {
    const { guests, questions } = await readEverything(getDatabase(), hosted.id);
    // As bytes, so that the text is not kept for a slow download.
    return new TextEncoder().encode(
      guestFile(guests, questions, { locale: event.locals.locale, timeZone: hosted.timezone })
    );
  });
  return new Response(file, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${m.export_file()}"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    }
  });
};
