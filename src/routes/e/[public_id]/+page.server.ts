import { error, fail, redirect } from '@sveltejs/kit';
import { isDateOutdated, isUnconfirmed, lastChange } from '#lib/confirmation.ts';
import { may } from '#lib/event-rules.ts';
import { companionLimit, statusChoices } from '#lib/response-rules.ts';
import {
  guestToken,
  hasPersonalLink,
  hostToken,
  rememberToken,
  renewAccess
} from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { findInvitation } from '#lib/server/db/events.ts';
import { findHostedEvent } from '#lib/server/db/host-links.ts';
import { findQuestions } from '#lib/server/db/questions.ts';
import { createResponse, findOwnResponse } from '#lib/server/db/responses.ts';
import { readDateState } from '#lib/server/event-state.ts';
import { invitationView } from '#lib/server/invitation-page.ts';
import { readResponse } from '#lib/server/response-form.ts';
import { isToken, newToken } from '#lib/server/token.ts';
import type { Actions, PageServerLoad } from './$types';

/** Shows the view of the guests, also to the host. */
export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const found = await findInvitation(getDatabase(), publicId);
  if (!found) {
    const token = hostToken(event);
    const hosted = token && (await findHostedEvent(getDatabase(), publicId, token));
    if (hosted && hosted.status === 'draft') redirect(303, `/e/${publicId}/host/preview`);
    error(404);
  }
  const { open, full, paused, openReplies, deleteAfter } = found;
  await renewAccess(event, { publicId, deleteAfter });
  const guest = guestToken(event);
  const own = guest && (await findOwnResponse(getDatabase(), publicId, guest));
  const asks =
    own &&
    may('confirm', found.phase) &&
    isUnconfirmed({ status: own.response.status, confirmedAt: own.confirmedAt }, found);
  return {
    ...(await invitationView(event, publicId, found)),
    maxCompanions: companionLimit(found),
    choices: statusChoices(found),
    open,
    full,
    paused,
    /** Without, only people with a personal link can respond. */
    openReplies,
    /** This visitor has opened a personal link of this event. So nobody responds twice by mistake. */
    personal: await hasPersonalLink(event, publicId),
    /** This visitor has already responded, on this device. */
    responded: own !== undefined,
    /** What this visitor has not confirmed since the date has changed. */
    unconfirmed: asks
      ? {
          ...{ id: own.response.id, status: own.response.status },
          ...{ reason: lastChange(found)?.reason, outdated: isDateOutdated(own.confirmedAt, found) }
        }
      : undefined,
    // Part of the form, so that sending it twice does not create two responses.
    token: newToken()
  };
};

export const actions: Actions = {
  default: async (event) => {
    const publicId = event.params.public_id;
    const form = await readForm(event.request);
    const token = form.get('token');
    if (!isToken(token)) error(400);
    const { input, values, problems } = readResponse(
      form,
      await findQuestions(getDatabase(), publicId)
    );
    // Keeps the token, so that the corrected form still belongs to the same response.
    const dateOf = readDateState(form);
    if (!input) return fail(400, { token, dateOf, values, problems });

    const response = await createResponse(getDatabase(), publicId, token, input, dateOf);
    if (!response) error(404);
    if (response === 'crowded') {
      return fail(400, {
        token,
        dateOf,
        values,
        problems: { ...problems, companions: true as const }
      });
    }
    if (response === 'unavailable') {
      return fail(400, {
        token,
        dateOf,
        values,
        problems: { ...problems, status: 'unavailable' as const }
      });
    }
    if (response === 'unanswered') {
      // The host has changed the questions a moment ago.
      const again = readResponse(form, await findQuestions(getDatabase(), publicId));
      return fail(400, { token, dateOf, values: again.values, problems: again.problems });
    }
    // The page explains it, because it shows the state of the event as it is now.
    if (response === 'closed' || response === 'paused' || response === 'full') {
      return fail(409, { token, dateOf, values, problems });
    }
    // The same. Nothing is stored, also when the form was opened before the host has decided it.
    if (response === 'personal') return fail(409, { token, dateOf, values, problems });
    // The page shows the date as it is now, and the form is about that from here on.
    if (response === 'moved') return fail(409, { token, moved: true, values, problems });
    // Without the token, so that the form gets a new one and belongs to a new response.
    if (response === 'different') return fail(409, { used: true, values, problems });
    rememberToken(event, 'guest', token, { publicId, deleteAfter: response.deleteAfter });
    redirect(303, `/e/${publicId}/reply`);
  }
};
