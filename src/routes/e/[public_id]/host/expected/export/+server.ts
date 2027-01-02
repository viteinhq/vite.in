import { error } from '@sveltejs/kit';
import { matchLocale } from '#lib/locale.ts';
import { m } from '#lib/paraglide/messages.js';
import { requireHost } from '#lib/server/access.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readExpected } from '#lib/server/db/expected.ts';
import { writeList } from '#lib/server/expected-text.ts';
import type { RequestHandler } from './$types';

/**
 * The expected guests as a text that can be pasted again, also for a cancelled event. The name of
 * the file says nothing about the event, because others may see it. Needs no pieces like the other
 * download: the longest list has about 200 KB.
 */
export const GET: RequestHandler = async (event) => {
  const publicId = event.params.public_id;
  const { token, hosted } = await requireHost(event, publicId);
  const households = await readExpected(getDatabase(), { publicId, token });
  // The link may have been revoked since.
  if (!households) error(404);
  const text = writeList(
    households.map(({ people }) => people),
    matchLocale(hosted.locale) ?? event.locals.locale
  );
  return new Response(text, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'content-disposition': `attachment; filename="${m.expected_export_file()}"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    }
  });
};
