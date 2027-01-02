import { error } from '@sveltejs/kit';
import { matchLocale } from '#lib/locale.ts';
import { m } from '#lib/paraglide/messages.js';
import { requireHost } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { createAllLinks } from '#lib/server/db/guest-links.ts';
import { readText, requireRight, resultOf } from '#lib/server/expected-page.ts';
import { finish } from '#lib/server/host-page.ts';
import { linkTable } from '#lib/server/link-export.ts';
import { isToken } from '#lib/server/token.ts';
import type { RequestHandler } from './$types';

/**
 * Gives every household a link and sends them as a file. Only as a form, because it changes
 * something. The same form gets the same file again, and creates nothing. The file contains secrets,
 * so nothing keeps it, and its name says nothing about the event.
 */
export const POST: RequestHandler = async (event) => {
  const { hosted } = await requireHost(event, event.params.public_id);
  const form = await readForm(event.request);
  const key = form.get('key');
  if (!isToken(key)) error(400);
  const right = await requireRight(event);
  const result = resultOf(
    event,
    await createAllLinks(getDatabase(), right, key, readText(form, 'state'))
  );
  // The page says why, and has a new form.
  if (typeof result === 'string') finish(event, result, 'personal');
  const { locale } = event.locals;
  const table = linkTable(result, {
    ...{ origin: event.url.origin, locale },
    invitation: matchLocale(hosted.locale) ?? locale
  });
  return new Response(table, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${m.links_all_file()}"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    }
  });
};
