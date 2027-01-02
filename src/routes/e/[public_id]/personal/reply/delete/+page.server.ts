import { error, redirect } from '@sveltejs/kit';
import { refusePersonal, requirePersonal } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { deletePersonally } from '#lib/server/db/personal-responses.ts';
import { isUuid } from '#lib/uuid.ts';
import type { Actions, PageServerLoad } from './$types';

/** Only asks. Nothing is deleted before somebody of the household sends the form. */
export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const { own, event: invitation } = await requirePersonal(event, publicId);
  if (!own) redirect(303, `/e/${publicId}/personal`);
  const { id, guestName } = own.response;
  return { title: invitation.title, id, guestName };
};

export const actions: Actions = {
  /**
   * Deletes the response at once, in every state of the event. The same form once more deletes nothing
   * else. It leads to the same page, or to status 404 when the household has responded again since.
   */
  default: async (event) => {
    const publicId = event.params.public_id;
    const { token } = await requirePersonal(event, publicId);
    const form = await readForm(event.request);
    const id = form.get('id');
    if (!isUuid(id)) error(404);
    const result = await deletePersonally(getDatabase(), publicId, token, id);
    if (result === 'ended') refusePersonal(event, publicId);
    // The household has another response by now, and this form is not about that one.
    if (!result) error(404);
    redirect(303, `/e/${publicId}/personal/reply/deleted`);
  }
};
