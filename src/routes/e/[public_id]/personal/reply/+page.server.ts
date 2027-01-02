import { error, fail, redirect } from '@sveltejs/kit';
import { isDateOutdated, isUnconfirmed, lastChange } from '#lib/confirmation.ts';
import { eventFacts } from '#lib/event-facts.ts';
import { may } from '#lib/event-rules.ts';
import { requirePersonal } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { findQuestions } from '#lib/server/db/questions.ts';
import { changeResponse } from '#lib/server/db/responses.ts';
import { dateState, readDateState } from '#lib/server/event-state.ts';
import { readPeopleState } from '#lib/server/expected-state.ts';
import { householdValues, readHouseholdResponse } from '#lib/server/household-response.ts';
import { groupOf, householdForm, invitationOf, withProblem } from '#lib/server/personal-page.ts';
import { readState, stateOf } from '#lib/server/response-state.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * The one response of this household. It says nothing about the link of whoever has responded first,
 * and nothing about responses that the host has assigned.
 */
export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const found = await requirePersonal(event, publicId);
  if (!found.own) redirect(303, `/e/${publicId}/personal`);
  const invitation = invitationOf(found);
  const { confirmedAt, createdAt, changedByHost } = found.own;
  const { id, ...own } = found.own.response;
  const last = lastChange(invitation);
  const isDue = isUnconfirmed({ status: own.status, confirmedAt }, invitation);
  return {
    ...householdForm(found),
    facts: eventFacts(invitation, event.locals.locale),
    questions: await findQuestions(getDatabase(), publicId),
    open: invitation.open,
    paused: invitation.paused,
    cancelled: invitation.phase === 'cancelled',
    /** Part of every form about the date. */
    dateState: dateState(invitation),
    /** What the household is asked, as long as that is possible. */
    asks: isDue && may('confirm', invitation.phase) ? last?.reason : undefined,
    /** What the household has agreed to before was another date. */
    outdated: isDateOutdated(confirmedAt, invitation),
    offersCalendar: own.status !== 'no' && may('calendar', invitation.phase),
    /** Somebody has agreed again after a change. */
    confirmed:
      invitation.open && own.status !== 'no' && !isDue && !!last && createdAt.getTime() < last.at,
    id,
    response: own,
    values: householdValues(own, groupOf(found)),
    /** What the form is about. */
    state: stateOf(own),
    changedByHost
  };
};

export const actions: Actions = {
  default: async (event) => {
    const publicId = event.params.public_id;
    const found = await requirePersonal(event, publicId);
    const form = await readForm(event.request);
    // Somebody of the household may have deleted it since. This form is not about another one.
    const id = found.own?.response.id;
    if (!id || form.get('id') !== id) error(404);
    const group = groupOf(found);
    const read = async () =>
      readHouseholdResponse(form, await findQuestions(getDatabase(), publicId), group);
    const { sent, values, problems } = await read();
    // Keeps the state, so that the corrected form is still about what the guest has seen.
    const notice = undefined as undefined | 'altered' | 'moved' | 'outdated';
    const sentState = {
      ...{ state: readState(form), dateOf: readDateState(form) },
      peopleState: readPeopleState(form)
    };
    const kept = { notice, ...sentState, values, problems };
    if (!sent) return fail(400, kept);

    const result = await changeResponse(
      getDatabase(),
      publicId,
      { personal: found.token },
      id,
      { ...sent, peopleState: kept.peopleState },
      kept.dateOf,
      kept.state
    );
    if (!result) {
      // Ends with an explanation when the host has revoked the link a moment ago.
      await requirePersonal(event, publicId);
      error(404);
    }
    if (result === 'moved')
      return fail(409, { ...kept, notice: 'moved' as const, dateOf: undefined });
    // The page shows what is stored now, and the form is about that from here on.
    if (result === 'outdated')
      return fail(409, { ...kept, notice: 'outdated' as const, state: undefined });
    if (result === 'altered')
      return fail(409, { ...kept, notice: 'altered' as const, peopleState: undefined });
    if (result === 'nobody' || result === 'crowded' || result === 'unavailable') {
      return fail(400, { ...kept, problems: withProblem(problems, result, group) });
    }
    if (result === 'unanswered') {
      // The host has changed the questions a moment ago.
      const again = await read();
      return fail(400, { ...kept, values: again.values, problems: again.problems });
    }
    // The page explains it, because `open` is false now.
    if (result === 'closed') return fail(409, kept);
    redirect(303, `/e/${publicId}/personal/reply`);
  }
};
