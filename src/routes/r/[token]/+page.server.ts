import { error, redirect } from '@sveltejs/kit';
import { rememberToken } from '#lib/server/access.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { findResponseLink } from '#lib/server/db/responses.ts';
import { isToken } from '#lib/server/token.ts';
import type { PageServerLoad } from './$types';

// Otherwise an address with a slash at the end first gets an answer that repeats the token.
export const trailingSlash = 'ignore';

/** Exchanges the link of a guest for a cookie and leads to an address without the token. */
export const load: PageServerLoad = async (event) => {
  const { token } = event.params;
  const target = isToken(token) ? await findResponseLink(getDatabase(), token) : undefined;
  if (!target) error(404);
  rememberToken(event, 'guest', token, target);
  redirect(303, `/e/${target.publicId}/reply`);
};
