import { error, redirect } from '@sveltejs/kit';
import { forgetToken, hostToken, requireHost } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { deleteHostedEvent } from '#lib/server/db/host-links.ts';
import { countResponses } from '#lib/server/db/responses.ts';
import { deleteFilesSoon } from '#lib/server/jobs.ts';
import type { Actions, PageServerLoad } from './$types';

/** Only asks. Nothing is deleted before the host sends the form. */
export const load: PageServerLoad = async (event) => {
  const { hosted } = await requireHost(event, event.params.public_id);
  return { title: hosted.title, responses: await countResponses(getDatabase(), hosted.id) };
};

export const actions: Actions = {
  /** Deletes the event at once. A second form finds nothing any more and gets status 404. */
  default: async (event) => {
    // Has no fields, but the same limits as every other form.
    await readForm(event.request);
    const publicId = event.params.public_id;
    const token = hostToken(event);
    if (!token || !(await deleteHostedEvent(getDatabase(), publicId, token))) error(404);
    deleteFilesSoon();
    forgetToken(event, 'host', publicId);
    redirect(303, '/deleted');
  }
};
