import { error, fail, redirect } from '@sveltejs/kit';
import { rememberToken, renewAccess } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { findInvitation } from '#lib/server/db/events.ts';
import { createResponse } from '#lib/server/db/responses.ts';
import { readResponse } from '#lib/server/response-form.ts';
import { isToken, newToken } from '#lib/server/token.ts';
import type { Actions, PageServerLoad } from './$types';

/** Shows the view of the guests, also to the host. */
export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const invitation = await findInvitation(getDatabase(), publicId);
  if (!invitation) error(404);
  // Not after a form that was rejected. That one changes no cookie.
  if (event.request.method !== 'POST') await renewAccess(event, publicId);
  return {
    ...invitation,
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
    const { input, values, problems } = readResponse(form);
    // Keeps the token, so that the corrected form still belongs to the same response.
    if (!input) return fail(400, { token, values, problems });

    const response = await createResponse(getDatabase(), publicId, token, input);
    if (!response) error(404);
    // The page explains it, because `open` is false now.
    if (response === 'closed') return fail(409, { token, values, problems });
    // Without the token, so that the form gets a new one and belongs to a new response.
    if (response === 'different') return fail(409, { used: true, values, problems });
    rememberToken(event, 'guest', token, { publicId, deleteAfter: response.deleteAfter });
    redirect(303, `/e/${publicId}/reply`);
  }
};
