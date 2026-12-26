import { error, fail, redirect } from '@sveltejs/kit';
import { isDateOutdated, isUnconfirmed, lastChange } from '#lib/confirmation.ts';
import { eventFacts } from '#lib/event-facts.ts';
import { may } from '#lib/event-rules.ts';
import { requireResponse } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { confirmResponse } from '#lib/server/db/responses.ts';
import { dateState, readDateState } from '#lib/server/event-state.ts';
import type { Actions, PageServerLoad } from './$types';

/** Only asks. Nothing is confirmed before the guest sends the form. */
export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const { response, confirmedAt, event: invitation } = await requireResponse(event, publicId);
  const { id, status } = response;
  const isPossible = may('confirm', invitation.phase);
  if (isPossible && !isUnconfirmed({ status, confirmedAt }, invitation)) {
    redirect(303, `/e/${publicId}/reply`);
  }
  return {
    ...{ id, status, isPossible },
    facts: eventFacts(invitation, event.locals.locale),
    cancelled: invitation.phase === 'cancelled',
    reason: lastChange(invitation)?.reason,
    outdated: isDateOutdated(confirmedAt, invitation),
    dateState: dateState(invitation)
  };
};

export const actions: Actions = {
  /** Confirms the response for the date that the guest has seen. Twice does no harm. */
  default: async (event) => {
    const publicId = event.params.public_id;
    const { token, response } = await requireResponse(event, publicId);
    const form = await readForm(event.request);
    // Another tab may have opened another response in the meantime. This form is not about that one.
    const { id } = response;
    if (form.get('id') !== id) error(404);
    const result = await confirmResponse(
      ...([getDatabase(), publicId, token, id, readDateState(form)] as const)
    );
    if (!result) error(404);
    // The page explains it, because it shows how things are now.
    if (result === 'closed' || result === 'moved') return fail(409, { reason: result });
    redirect(303, `/e/${publicId}/reply`);
  }
};
