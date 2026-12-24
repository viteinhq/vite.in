import { error, fail, redirect } from '@sveltejs/kit';
import { requireResponse } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { changeResponse } from '#lib/server/db/responses.ts';
import { eventFacts } from '#lib/server/event-facts.ts';
import { readResponse } from '#lib/server/response-form.ts';
import type { ResponseValues } from '#lib/response.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const { token, response, event: invitation } = await requireResponse(event, publicId);
  const { hostName, maxCompanions, open, full } = invitation;
  const { id, ...own } = response;
  const { guestName, isChild, status, note, companionAdults, companionChildren } = own;
  const values: ResponseValues = {
    name: guestName,
    age: isChild ? 'child' : 'adult',
    status,
    companionAdults: String(companionAdults),
    companionChildren: String(companionChildren),
    note: note ?? ''
  };
  return {
    facts: eventFacts(invitation, event.locals.locale),
    hostName,
    maxCompanions,
    open,
    full,
    id,
    response: own,
    values,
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
    const { input, values, problems } = readResponse(form);
    if (!input) return fail(400, { values, problems });

    const result = await changeResponse(getDatabase(), publicId, token, id, input);
    if (!result) error(404);
    if (result === 'crowded') {
      return fail(400, { values, problems: { ...problems, companions: true as const } });
    }
    // The page explains it, because `open` is false now.
    if (result === 'closed') return fail(409, { values, problems });
    redirect(303, `/e/${publicId}/reply`);
  }
};
