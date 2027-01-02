import { error, redirect } from '@sveltejs/kit';
import { rememberToken } from '#lib/server/access.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { findPersonalLink } from '#lib/server/db/personal-links.ts';
import { isToken } from '#lib/server/token.ts';
import type { PageServerLoad } from './$types';

// Otherwise an address with a slash at the end first gets an answer that repeats the token.
export const trailingSlash = 'ignore';

/**
 * Exchanges the link of a household for a cookie and leads to an address without the token. Chats
 * follow it for their preview. Nothing is stored about that, nor about anybody who opens it.
 */
export const load: PageServerLoad = async (event) => {
  const { token } = event.params;
  const target = isToken(token) ? await findPersonalLink(getDatabase(), token) : undefined;
  if (!target) error(404);
  rememberToken(event, 'personal', token, target);
  redirect(303, `/e/${target.publicId}/personal`);
};
