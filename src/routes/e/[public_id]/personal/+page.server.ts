import { error, fail, redirect } from '@sveltejs/kit';
import { isDateOutdated, isUnconfirmed, lastChange } from '#lib/confirmation.ts';
import { may } from '#lib/event-rules.ts';
import { greetingNames } from '#lib/household-form.ts';
import { refusePersonal, rememberToken, requirePersonal } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { respondPersonally } from '#lib/server/db/personal-responses.ts';
import { findQuestions } from '#lib/server/db/questions.ts';
import { readDateState } from '#lib/server/event-state.ts';
import { readPeopleState } from '#lib/server/expected-state.ts';
import { readHouseholdResponse } from '#lib/server/household-response.ts';
import { invitationView } from '#lib/server/invitation-page.ts';
import { householdForm, invitationOf, withProblem } from '#lib/server/personal-page.ts';
import { stateOf } from '#lib/server/response-state.ts';
import { isToken, newToken } from '#lib/server/token.ts';
import type { Actions, PageServerLoad } from './$types';

/** The invitation for one household. */
export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const found = await requirePersonal(event, publicId);
  const { own, hasOther } = found;
  const invitation = invitationOf(found);
  const { open, full, paused } = invitation;
  const asks =
    own &&
    may('confirm', invitation.phase) &&
    isUnconfirmed({ status: own.response.status, confirmedAt: own.confirmedAt }, invitation);
  return {
    ...(await invitationView(event, publicId, invitation)),
    ...householdForm(found),
    names: greetingNames(found.people, event.locals.locale),
    open,
    full,
    paused,
    /** The host has assigned a response to this household. It says nothing else about it. */
    hasOther,
    /** What the form is about when somebody of the household has already responded. */
    own: own && {
      ...{ id: own.response.id, state: stateOf(own.response) },
      /** Only the page after a form shows it. */
      ...(event.request.method === 'POST' && {
        ...{ response: own.response, changedByHost: own.changedByHost }
      })
    },
    /** What the household has not confirmed since the date has changed. */
    unconfirmed: asks
      ? {
          ...{ id: own.response.id, status: own.response.status },
          reason: lastChange(invitation)?.reason,
          outdated: isDateOutdated(own.confirmedAt, invitation)
        }
      : undefined,
    // Part of the form, so that sending it twice does not create two responses.
    token: newToken()
  };
};

export const actions: Actions = {
  /** The first response of the household. Every change has a page of its own. */
  default: async (event) => {
    const publicId = event.params.public_id;
    const found = await requirePersonal(event, publicId);
    const form = await readForm(event.request);
    const token = form.get('token');
    if (!isToken(token)) error(400);
    const group = { people: found.people };
    const read = async () =>
      readHouseholdResponse(form, await findQuestions(getDatabase(), publicId), group);
    const { sent, values, problems } = await read();
    const dateOf = readDateState(form);
    // Keeps the token, so that the corrected form still belongs to the same response.
    const notice = undefined as undefined | 'answered' | 'altered' | 'moved' | 'used';
    const peopleState = readPeopleState(form);
    const kept = { notice, token, dateOf, peopleState, values, problems };
    // Also a form with a problem is about the response of the household from here on.
    if (!sent)
      return found.own ? fail(409, { ...kept, notice: 'answered' as const }) : fail(400, kept);

    const response = await respondPersonally(
      getDatabase(),
      publicId,
      { personal: found.token, answer: token },
      { ...sent, peopleState },
      dateOf
    );
    if (!response) error(404);
    if (response === 'ended') refusePersonal(event, publicId);
    // The form is about the response of the household from here on.
    if (response === 'answered') {
      return fail(409, { ...kept, notice: 'answered' as const });
    }
    if (response === 'altered')
      return fail(409, { ...kept, notice: 'altered' as const, peopleState: undefined });
    if (response === 'moved') {
      return fail(409, { ...kept, notice: 'moved' as const, dateOf: undefined });
    }
    // The page explains it, because it shows the state of the event as it is now.
    if (response === 'closed' || response === 'paused' || response === 'full') {
      return fail(409, kept);
    }
    if (response === 'nobody' || response === 'crowded' || response === 'unavailable') {
      return fail(400, { ...kept, problems: withProblem(problems, response, group) });
    }
    if (response === 'unanswered') {
      // The host has changed the questions a moment ago.
      const again = await read();
      return fail(400, { ...kept, values: again.values, problems: again.problems });
    }
    // Only possible for a form whose response has changed since. The household has none any more.
    if (response === 'different')
      return fail(409, { ...kept, notice: 'used' as const, token: undefined });
    // Whoever responds first gets the link of the response, as over the open link.
    rememberToken(event, 'guest', token, { publicId, deleteAfter: response.deleteAfter });
    redirect(303, `/e/${publicId}/reply`);
  }
};
