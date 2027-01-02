import { error, redirect } from '@sveltejs/kit';
import { forgetToken, guestToken, requireResponse } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { deleteResponse } from '#lib/server/db/responses.ts';
import { isUuid } from '#lib/uuid.ts';
import type { Actions, PageServerLoad } from './$types';

/** Only asks. Nothing is deleted before the guest sends the form. */
export const load: PageServerLoad = async (event) => {
  const found = await requireResponse(event, event.params.public_id);
  const { response, event: invitation, household } = found;
  return {
    ...{ title: invitation.title, id: response.id, guestName: response.guestName },
    /** It is the response of everybody with the personal link of the household. */
    shared: household !== undefined
  };
};

export const actions: Actions = {
  /** Deletes the response at once, in every state of the event. A second form does no harm. */
  default: async (event) => {
    const publicId = event.params.public_id;
    const form = await readForm(event.request);
    const token = guestToken(event);
    const id = form.get('id');
    // Another tab may have opened another response in the meantime. This form is not about that one.
    if (!token || !isUuid(id)) error(404);
    if (!(await deleteResponse(getDatabase(), publicId, token, id))) error(404);
    forgetToken(event, 'guest', publicId);
    redirect(303, `/e/${publicId}/reply/deleted`);
  }
};
