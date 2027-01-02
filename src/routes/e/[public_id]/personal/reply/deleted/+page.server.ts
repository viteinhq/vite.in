import { redirect } from '@sveltejs/kit';
import { requirePersonal } from '#lib/server/access.ts';
import type { PageServerLoad } from './$types';

/**
 * The household arrives here after the deletion. When somebody has responded again since, the page
 * would no longer be true.
 */
export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const { own } = await requirePersonal(event, publicId);
  if (own) redirect(303, `/e/${publicId}/personal`);
};
