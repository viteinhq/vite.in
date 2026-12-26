import { error } from '@sveltejs/kit';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { findGuest, removeGuest } from '#lib/server/db/guests.ts';
import { finish, requirePublished } from '#lib/server/host-page.ts';
import { isUuid } from '#lib/uuid.ts';
import type { Actions, PageServerLoad } from './$types';

/** Only asks. Nothing is deleted before the host sends the form. */
export const load: PageServerLoad = async (event) => {
  const { hosted } = await requirePublished(event);
  const id = event.url.searchParams.get('id');
  if (!isUuid(id)) error(404);
  const guest = await findGuest(getDatabase(), hosted.id, id);
  if (!guest) finish(event, 'gone');
  const { guestName, status, isChild, companionAdults, companionChildren, addedByHost } = guest;
  return { guestName, status, isChild, companionAdults, companionChildren, addedByHost };
};

export const actions: Actions = {
  /** Deletes the response at once, in every state of the event. A second form does no harm. */
  default: async (event) => {
    // Has no fields, but the same limits as every other form.
    await readForm(event.request);
    const { right } = await requirePublished(event);
    const id = event.url.searchParams.get('id');
    if (!isUuid(id)) error(404);
    if (!(await removeGuest(getDatabase(), right, id))) error(404);
    finish(event, 'removed');
  }
};
