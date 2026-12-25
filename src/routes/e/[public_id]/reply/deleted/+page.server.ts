import { error } from '@sveltejs/kit';
import { getDatabase } from '#lib/server/db/client.ts';
import { findInvitation } from '#lib/server/db/events.ts';
import type { PageServerLoad } from './$types';

/** The guest arrives here after the deletion. The page knows nothing about the response. */
export const load: PageServerLoad = async ({ params }) => {
  if (!(await findInvitation(getDatabase(), params.public_id))) error(404);
};
