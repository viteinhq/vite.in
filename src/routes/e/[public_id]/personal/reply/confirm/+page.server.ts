import { error, fail, redirect } from '@sveltejs/kit';
import { isDateOutdated, isUnconfirmed, lastChange } from '#lib/confirmation.ts';
import { eventFacts } from '#lib/event-facts.ts';
import { may } from '#lib/event-rules.ts';
import { requirePersonal } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { confirmResponse } from '#lib/server/db/responses.ts';
import { dateState, readDateState } from '#lib/server/event-state.ts';
import type { Actions, PageServerLoad } from './$types';

/** Only asks. Nothing is confirmed before somebody of the household sends the form. */
export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const { own, event: invitation } = await requirePersonal(event, publicId);
  const isPossible = may('confirm', invitation.phase);
  if (!own) redirect(303, `/e/${publicId}/personal`);
  const { confirmedAt } = own;
  const { id, status } = own.response;
  if (isPossible && !isUnconfirmed({ status, confirmedAt }, invitation)) {
    redirect(303, `/e/${publicId}/personal/reply`);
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
  /** Confirms the response for the date that the household has seen. Twice does no harm. */
  default: async (event) => {
    const publicId = event.params.public_id;
    const { token, own } = await requirePersonal(event, publicId);
    const form = await readForm(event.request);
    const id = own?.response.id;
    if (!id || form.get('id') !== id) error(404);
    const result = await confirmResponse(
      ...([getDatabase(), publicId, { personal: token }, id, readDateState(form)] as const)
    );
    if (!result) {
      // Ends with an explanation when the host has revoked the link a moment ago.
      await requirePersonal(event, publicId);
      error(404);
    }
    // The page explains it, because it shows how things are now.
    if (result === 'closed' || result === 'moved') return fail(409, { reason: result });
    redirect(303, `/e/${publicId}/personal/reply`);
  }
};
