import { error, fail, redirect } from '@sveltejs/kit';
import { requireResponse } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { changeResponse } from '#lib/server/db/responses.ts';
import { readResponse } from '#lib/server/response-form.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const { response } = await requireResponse(event, event.params.public_id);
  const { id, guestName, status, note, title, open } = response;
  return { id, title, open, values: { name: guestName, status, note: note ?? '' } };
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
    if (!input) return fail(400, { id, values, problems });

    const result = await changeResponse(getDatabase(), publicId, token, id, input);
    if (!result) error(404);
    // The page explains it, because `open` is false now.
    if (result === 'closed') return fail(409, { id, values, problems });
    redirect(303, `/e/${publicId}/reply`);
  }
};
