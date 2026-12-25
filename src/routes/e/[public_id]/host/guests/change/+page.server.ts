import { error, fail } from '@sveltejs/kit';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { correctGuest, findGuest } from '#lib/server/db/guests.ts';
import { listQuestions } from '#lib/server/db/questions.ts';
import { readGuest } from '#lib/server/guest-form.ts';
import { finish, requirePublished } from '#lib/server/host-page.ts';
import { responseValues } from '#lib/server/response-form.ts';
import { readState, stateOf } from '#lib/server/response-state.ts';
import { isUuid } from '#lib/uuid.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const { hosted } = await requirePublished(event);
  const id = event.url.searchParams.get('id');
  if (!isUuid(id)) error(404);
  const guest = await findGuest(getDatabase(), hosted.id, id);
  // Perhaps the guest has deleted it since the list was opened.
  if (!guest) finish(event, 'gone');
  return {
    id,
    guest,
    cancelled: hosted.status === 'cancelled',
    questions: await listQuestions(getDatabase(), hosted.id),
    values: responseValues(guest),
    state: stateOf(guest)
  };
};

export const actions: Actions = {
  /** Changes status and companions. Everything else in the form is ignored. */
  default: async (event) => {
    const form = await readForm(event.request);
    const { right, hosted } = await requirePublished(event);
    const id = event.url.searchParams.get('id');
    if (!isUuid(id)) error(404);
    const guest = await findGuest(getDatabase(), hosted.id, id);
    if (!guest) finish(event, 'gone');
    const state = readState(form);
    const { input, values, problems } = readGuest(form, guest);
    // Keeps the state, so that the corrected form is still about what the host has seen.
    if (!input) return fail(400, { state, values, problems });
    const result = await correctGuest(getDatabase(), right, id, state, input);
    if (!result) error(404);
    if (result === 'changed' || result === 'gone') finish(event, result);
    // The page shows what is stored now. The form takes over its state when it is `outdated`.
    return fail(409, { reason: result, values, problems });
  }
};
