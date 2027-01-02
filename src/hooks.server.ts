import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { getRequestEvent } from '$app/server';
import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { BODY_LIMIT, LARGER_BODY_LIMITS } from '#lib/server/body-limits.ts';
import { limitBody } from '#lib/server/body.ts';
import { compressPage } from '#lib/server/compression.ts';
import { readConfig, warnAboutMissing } from '#lib/server/config.ts';
import { openCreateAccess } from '#lib/server/create-access.ts';
import { TooManyComparisons } from '#lib/server/db/assignments.ts';
import { openDatabase } from '#lib/server/db/client.ts';
import { migrateDatabase } from '#lib/server/db/migrate.ts';
import { isLockTimeout } from '#lib/server/db/retry.ts';
import { startJobs } from '#lib/server/jobs.ts';
import { admitList, isList } from '#lib/server/list-upload.ts';
import { folderProblem, reportStorage } from '#lib/server/picture-files.ts';
import { admitUpload, isUpload } from '#lib/server/picture-upload.ts';
import { addMissingPolicy } from '#lib/server/headers.ts';
import { resolveLocale } from '#lib/server/locale.ts';
import { describeError, stopApp } from '#lib/server/log.ts';

/**
 * The only page that is compressed: it is the first one of a guest, on a phone. It contains no secret
 * but the token for its form, which is new each time.
 */
const COMPRESSED = '/e/[public_id]';

let ownOrigin: string;

/** Runs before the server accepts requests. An error here keeps the app from starting. */
export const init: ServerInit = async () => {
  const config = readConfig();
  const { databaseUrl, dataDir, origin } = config;
  ownOrigin = origin;
  warnAboutMissing(config);
  await openCreateAccess(config.createCode);
  try {
    await migrateDatabase(databaseUrl);
  } catch (error) {
    // Safe to log, and it helps more than the description of an unexpected error.
    stopApp(error instanceof Error ? error.message : 'The database could not be migrated');
  }
  openDatabase(databaseUrl);
  startJobs(databaseUrl, dataDir);
  reportStorage(await folderProblem(dataDir));
};

// Every request has its own language. Code without a request has to name one for each text.
overwriteGetLocale(() => getRequestEvent().locals.locale);

export const handle: Handle = async ({ event, resolve }) => {
  // The adapter appends the request line to ORIGIN, so an unusual one can lead to another domain.
  // Everything that builds links from `event.url` relies on this check.
  if (event.url.origin !== ownOrigin) return new Response('Bad Request', { status: 400 });

  // A secret link takes no form. SvelteKit would repeat the address in some answers.
  if (event.request.method === 'POST' && /^\/[hpr]\//.test(event.route.id ?? '')) {
    return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
  }

  if (!isUpload(event) && !isList(event)) {
    // Before anything else can read it, and for every route that does not say otherwise.
    const larger = event.route.id === null ? undefined : LARGER_BODY_LIMITS[event.route.id];
    return answer({ event, resolve }, await limitBody(event.request, larger ?? BODY_LIMIT));
  }
  // Larger bodies, which only a host may send. Each has a place until nothing needs it any more.
  const { request, leave } = await (isUpload(event) ? admitUpload(event) : admitList(event));
  try {
    return await answer({ event, resolve }, request);
  } finally {
    leave();
  }
};

/** Answers a request whose body has been checked. */
async function answer(
  { event, resolve }: Parameters<Handle>[0],
  request: Request
): Promise<Response> {
  // SvelteKit hands this same object to every route. Only the type calls the field read-only.
  Object.assign(event, { request });

  const locale = await resolveLocale(event);
  event.locals.locale = locale;
  const response = await resolve(event, {
    transformPageChunk: ({ html }) =>
      html.replace('<html lang="%lang%">', `<html lang="${locale}">`)
  });
  if (response.headers.get('content-type')?.startsWith('text/html')) {
    response.headers.append('vary', 'Cookie, Accept-Language');
  }
  addMissingPolicy(response.headers);
  // Neither the answer to a form nor the data that SvelteKit loads for a link.
  const isVisit = event.request.method === 'GET' || event.request.method === 'HEAD';
  return event.route.id === COMPRESSED && isVisit && !event.isDataRequest
    ? compressPage(response, event.request.headers.get('accept-encoding'))
    : response;
}

/** Replaces the default of SvelteKit, which logs errors with all their data. */
export const handleError: HandleServerError = ({ kind, error, event }) => {
  // All other kinds are expected, such as a page that does not exist.
  if (kind !== 'unknown') return;
  // Not worth a line in the log: the same page works again a moment later.
  if (error instanceof TooManyComparisons) {
    // A form that stores something never compares names after that. It leads to another page, which
    // is opened on its own. So after a form, nothing is stored.
    const comparing = event.request.method === 'POST' ? 'form' : 'page';
    return { status: 503, message: 'Service Unavailable', comparing };
  }
  // The route is a pattern such as `/h/[token]`. The address could contain a secret link.
  console.error(`Unexpected error in ${event.route.id ?? 'no route'}: ${describeError(error)}`);
  // Others were changing the same event for too long. The same form can succeed a moment later.
  if (event.request.method === 'POST' && isLockTimeout(error))
    return { status: 503, message: 'Service Unavailable' };
};
