import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { getRequestEvent } from '$app/server';
import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { readConfig } from '#lib/server/config.ts';
import { openDatabase } from '#lib/server/db/client.ts';
import { migrateDatabase } from '#lib/server/db/migrate.ts';
import { resolveLocale } from '#lib/server/locale.ts';

/** Runs before the server accepts requests. An error here keeps the app from starting. */
export const init: ServerInit = async () => {
  const { databaseUrl } = readConfig();
  await migrateDatabase(databaseUrl);
  openDatabase(databaseUrl);
};

// Every request has its own language. Code without a request has to name one for each text.
overwriteGetLocale(() => getRequestEvent().locals.locale);

export const handle: Handle = async ({ event, resolve }) => {
  const locale = await resolveLocale(event);
  event.locals.locale = locale;
  const response = await resolve(event, {
    transformPageChunk: ({ html }) =>
      html.replace('<html lang="%lang%">', `<html lang="${locale}">`)
  });
  if (response.headers.get('content-type')?.startsWith('text/html')) {
    response.headers.append('vary', 'Cookie, Accept-Language');
  }
  return response;
};
