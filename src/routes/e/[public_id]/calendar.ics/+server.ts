import { calendarFile } from '#lib/server/calendar.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { findCalendarEntry } from '#lib/server/db/events.ts';
import { notFound } from '#lib/server/not-found.ts';
import type { RequestHandler } from './$types';

/**
 * The event as a file for calendars. The same for everybody with the link, whatever their cookies
 * say. Its name says nothing about the event, because others may see it.
 */
export const GET: RequestHandler = async ({ params, url }) => {
  const found = await findCalendarEntry(getDatabase(), params.public_id);
  if (!found) return notFound();
  return new Response(calendarFile(found, url.origin), {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'attachment; filename="invitation.ics"',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    }
  });
};
