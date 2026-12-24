import { error, fail, redirect } from '@sveltejs/kit';
import { eventFacts } from '#lib/event-facts.ts';
import { companionLimit, statusChoices } from '#lib/response-rules.ts';
import { requireResponse } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { findQuestions } from '#lib/server/db/questions.ts';
import { changeResponse } from '#lib/server/db/responses.ts';
import { readResponse, responseValues } from '#lib/server/response-form.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const { token, response, event: invitation } = await requireResponse(event, publicId);
  const { open, full, paused } = invitation;
  const { id, ...own } = response;
  return {
    facts: eventFacts(invitation, event.locals.locale),
    maxCompanions: companionLimit(invitation, own),
    choices: statusChoices(invitation, own),
    questions: await findQuestions(getDatabase(), publicId),
    open,
    full,
    paused,
    id,
    response: own,
    values: responseValues(own),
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
    const { input, values, problems } = readResponse(
      form,
      await findQuestions(getDatabase(), publicId)
    );
    if (!input) return fail(400, { values, problems });

    const result = await changeResponse(getDatabase(), publicId, token, id, input);
    if (!result) error(404);
    if (result === 'crowded') {
      return fail(400, { values, problems: { ...problems, companions: true as const } });
    }
    if (result === 'unavailable') {
      return fail(400, { values, problems: { ...problems, status: 'unavailable' as const } });
    }
    if (result === 'unanswered') {
      // The host has changed the questions a moment ago.
      const again = readResponse(form, await findQuestions(getDatabase(), publicId));
      return fail(400, { values: again.values, problems: again.problems });
    }
    // The page explains it, because `open` is false now.
    if (result === 'closed') return fail(409, { values, problems });
    redirect(303, `/e/${publicId}/reply`);
  }
};
