import { requirePersonal } from '#lib/server/access.ts';
import type { PageServerLoad } from './$types';

/** The household arrives here after the deletion. The page knows nothing about the response. */
export const load: PageServerLoad = async (event) => {
  await requirePersonal(event, event.params.public_id);
};
