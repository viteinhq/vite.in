import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { rememberToken, requireHost } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { readConfig } from '#lib/server/config.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { countAnswers, deleteQuestion, listQuestions } from '#lib/server/db/questions.ts';
import { isUuid } from '#lib/uuid.ts';
import type { Actions, PageServerLoad } from './$types';

/** The page and its form both take the question from the address. */
function questionId({ url }: RequestEvent): string {
  const id = url.searchParams.get('id');
  if (!isUuid(id)) error(404);
  return id;
}

/** Only asks. Nothing is deleted before the host sends the form. */
export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const { hosted } = await requireHost(event, publicId);
  const id = questionId(event);
  const questions = await listQuestions(getDatabase(), hosted.id);
  const question = questions.find((it) => it.id === id);
  // The other page also explains when nothing can be changed any more.
  if (!question || !hosted.editable) redirect(303, `/e/${publicId}/host/questions`);
  return { question, answers: await countAnswers(getDatabase(), id) };
};

export const actions: Actions = {
  /** Deletes the question at once. A second form changes nothing and leads to the same page. */
  default: async (event) => {
    const publicId = event.params.public_id;
    const form = await readForm(event.request);
    const { token } = await requireHost(event, publicId);
    const { retentionDays } = readConfig();
    const right = { publicId, token, retentionDays };
    const warned = form.get('warned') === 'yes';
    const deleted = await deleteQuestion(getDatabase(), right, questionId(event), warned);
    if (!deleted) error(404);
    // The first answer has arrived since the page was opened. It shows the warning now.
    if (deleted === 'answered') return fail(409, { answered: true });
    if (typeof deleted !== 'string') rememberToken(event, 'host', token, deleted);
    redirect(303, `/e/${publicId}/host/questions`);
  }
};
