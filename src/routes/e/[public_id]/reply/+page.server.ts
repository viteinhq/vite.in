import { error, fail, redirect } from '@sveltejs/kit';
import { isDateOutdated, isUnconfirmed, lastChange } from '#lib/confirmation.ts';
import { eventFacts } from '#lib/event-facts.ts';
import { may } from '#lib/event-rules.ts';
import { companionLimit, companionsAllowed, statusChoices } from '#lib/response-rules.ts';
import { requireResponse } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { findQuestions } from '#lib/server/db/questions.ts';
import { changeResponse } from '#lib/server/db/responses.ts';
import { dateState, readDateState } from '#lib/server/event-state.ts';
import { readResponse, responseValues } from '#lib/server/response-form.ts';
import { readState, stateOf } from '#lib/server/response-state.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const found = await requireResponse(event, publicId);
  const { token, response, changedByHost, household } = found;
  const invitation = {
    ...found.event,
    // The same people as over the personal link that leads to this response, too.
    maxCompanions: companionsAllowed(found.event.maxCompanions, household)
  };
  const { open, full, paused, openReplies } = invitation;
  const { id, ...own } = response;
  const last = lastChange(invitation);
  const { confirmedAt, createdAt } = found;
  const isDue = isUnconfirmed({ status: own.status, confirmedAt }, invitation);
  return {
    facts: eventFacts(invitation, event.locals.locale),
    maxCompanions: companionLimit(invitation, own),
    choices: statusChoices(invitation, own),
    questions: await findQuestions(getDatabase(), publicId),
    open,
    cancelled: invitation.phase === 'cancelled',
    /** Part of every form about the date. */
    dateState: dateState(invitation),
    /** What the guest is asked, as long as that is possible. */
    asks: isDue && may('confirm', invitation.phase) ? last?.reason : undefined,
    /** What the guest has agreed to before was another date. */
    outdated: isDateOutdated(confirmedAt, invitation),
    offersCalendar: own.status !== 'no' && may('calendar', invitation.phase),
    /** The guest has agreed again after a change. */
    confirmed: open && own.status !== 'no' && !isDue && !!last && createdAt.getTime() < last.at,
    full,
    paused,
    /** Without, nobody can respond over the open link. */
    openReplies,
    /** Everybody with the personal link of the household sees this response, too. */
    shared: household !== undefined,
    id,
    response: own,
    values: responseValues(own),
    /** What the form is about. */
    state: stateOf(own),
    changedByHost,
    /** Only for this guest. The database does not know it. */
    link: `${event.url.origin}/r/${token}`
  };
};

export const actions: Actions = {
  default: async (event) => {
    const publicId = event.params.public_id;
    const { token, response } = await requireResponse(event, publicId);
    const form = await readForm(event.request);
    // Another tab may have opened another response in the meantime. This form is not about that one.
    const { id } = response;
    if (form.get('id') !== id) error(404);
    const state = readState(form);
    const { input, values, problems } = readResponse(
      form,
      await findQuestions(getDatabase(), publicId)
    );
    // Keeps the state, so that the corrected form is still about what the guest has seen.
    const dateOf = readDateState(form);
    if (!input) return fail(400, { state, dateOf, values, problems });

    const result = await changeResponse(
      ...([getDatabase(), publicId, token, id, input, dateOf, state] as const)
    );
    if (!result) error(404);
    // The same for the date. A change of the response still counts when the form arrives again.
    if (result === 'moved') return fail(409, { moved: true, state, values, problems });
    // The page shows what is stored now, and the form is about that from here on.
    if (result === 'outdated') {
      return fail(409, { outdated: true, dateOf, values, problems });
    }
    if (result === 'crowded') {
      return fail(400, {
        state,
        dateOf,
        values,
        problems: { ...problems, companions: true as const }
      });
    }
    if (result === 'unavailable') {
      return fail(400, {
        state,
        dateOf,
        values,
        problems: { ...problems, status: 'unavailable' as const }
      });
    }
    if (result === 'unanswered') {
      // The host has changed the questions a moment ago.
      const again = readResponse(form, await findQuestions(getDatabase(), publicId));
      return fail(400, { state, dateOf, values: again.values, problems: again.problems });
    }
    // The page explains it, because `open` is false now.
    if (result === 'closed') return fail(409, { state, dateOf, values, problems });
    redirect(303, `/e/${publicId}/reply`);
  }
};
