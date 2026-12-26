import { error, fail, redirect } from '@sveltejs/kit';
import { eventFacts } from '#lib/event-facts.ts';
import { may } from '#lib/event-rules.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { confirmGuest, findGuest } from '#lib/server/db/guests.ts';
import { dateState, readDateState } from '#lib/server/event-state.ts';
import { finish, requirePublished } from '#lib/server/host-page.ts';
import { isUuid } from '#lib/uuid.ts';
import type { Actions, PageServerLoad } from './$types';

/** Only asks. Nothing is confirmed before the host sends the form. */
export const load: PageServerLoad = async (event) => {
  const { hosted, right } = await requirePublished(event);
  const id = event.url.searchParams.get('id');
  if (!isUuid(id)) error(404);
  const guest = await findGuest(getDatabase(), hosted.id, id);
  if (!guest) finish(event, 'gone');
  const isPossible = may('vouch', hosted.phase);
  if (isPossible && !guest.unconfirmed) redirect(303, `/e/${right.publicId}/host/guests`);
  return {
    guest: { ...guest, answers: {} },
    facts: eventFacts(hosted, event.locals.locale),
    isPossible,
    dateState: dateState(hosted)
  };
};

export const actions: Actions = {
  /** Enters that the guest has agreed to the date that the host has seen. Twice does no harm. */
  default: async (event) => {
    const form = await readForm(event.request);
    const { right } = await requirePublished(event);
    const id = event.url.searchParams.get('id');
    if (!isUuid(id)) error(404);
    const result = await confirmGuest(getDatabase(), right, id, readDateState(form));
    if (!result) error(404);
    if (result === 'confirmed' || result === 'gone') finish(event, result);
    if (result === 'same') redirect(303, `/e/${right.publicId}/host/guests`);
    // The page explains it, because it shows how things are now.
    return fail(409, { reason: result });
  }
};
