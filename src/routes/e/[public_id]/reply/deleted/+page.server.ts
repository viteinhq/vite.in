import { error, redirect } from '@sveltejs/kit';
import { guestToken } from '#lib/server/access.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { findInvitation } from '#lib/server/db/events.ts';
import { findOwnResponse } from '#lib/server/db/responses.ts';
import type { PageServerLoad } from './$types';

/**
 * The guest arrives here after the deletion, without a link to a response. When this device has one
 * again, the page would no longer be true.
 */
export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  if (!(await findInvitation(getDatabase(), publicId))) error(404);
  const token = guestToken(event);
  if (token && (await findOwnResponse(getDatabase(), publicId, token))) {
    redirect(303, `/e/${publicId}/reply`);
  }
};
