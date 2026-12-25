import { error, fail, redirect } from '@sveltejs/kit';
import { matchLocale } from '#lib/locale.ts';
import { MAX_QUESTIONS } from '#lib/question.ts';
import { parseCount } from '#lib/response.ts';
import { rememberToken, requireHost } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { readConfig } from '#lib/server/config.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { listQuestions, moveQuestion, saveQuestion } from '#lib/server/db/questions.ts';
import { countResponses } from '#lib/server/db/responses.ts';
import { questionValues, readQuestion } from '#lib/server/question-form.ts';
import { isUuid } from '#lib/uuid.ts';
import type { Actions, PageServerLoad } from './$types';

/** Shows the questions, with a form for a new one or for the one in the address. */
export const load: PageServerLoad = async (event) => {
  const { hosted } = await requireHost(event, event.params.public_id);
  const questions = await listQuestions(getDatabase(), hosted.id);
  /** Somebody has responded, so the questions keep their meaning. */
  const fixed = (await countResponses(getDatabase(), hosted.id)) > 0;
  const chosen = event.url.searchParams.get('edit');
  const edited = fixed ? undefined : questions.find(({ id }) => id === chosen);
  return {
    editable: hosted.editable,
    isDraft: hosted.status === 'draft',
    questions,
    fixed,
    full: questions.length >= MAX_QUESTIONS,
    edited: edited && { id: edited.id, values: questionValues(edited) },
    // Part of the form, so that sending it twice does not add two questions.
    id: crypto.randomUUID()
  };
};

export const actions: Actions = {
  /** Adds a question or changes one. The same form again adds nothing. */
  save: async (event) => {
    const publicId = event.params.public_id;
    const form = await readForm(event.request);
    const { token, hosted } = await requireHost(event, publicId);
    const id = form.get('id');
    const replaces = form.get('replaces') ?? undefined;
    if (!isUuid(id) || (replaces !== undefined && !isUuid(replaces))) error(400);
    // The page explains it, because `editable` is false now.
    if (!hosted.editable) return fail(409, { closed: true });

    const { input, values, problems } = readQuestion(
      form,
      matchLocale(hosted.locale) ?? event.locals.locale
    );
    if (!input) return fail(400, { id, replaces, values, problems });
    const { retentionDays } = readConfig();
    const right = { publicId, token, retentionDays };
    const saved = await saveQuestion(getDatabase(), right, { id, replaces, input });
    if (!saved) error(404);
    if (saved === 'closed') return fail(409, { closed: true });
    if (saved === 'double') {
      return fail(400, { id, replaces, values, problems: { type: 'double' as const } });
    }
    if (saved === 'full') return fail(409, { id, values, reason: 'full' as const });
    // Without the IDs, so that the same input can become a question of its own.
    if (saved === 'answered' || saved === 'gone') return fail(409, { values, reason: saved });
    if (saved !== 'same') rememberToken(event, 'host', token, saved);
    redirect(303, `/e/${publicId}/host/questions`);
  },

  /** Moves a question. The form names the new place, so that sending it twice moves it once. */
  move: async (event) => {
    const publicId = event.params.public_id;
    const form = await readForm(event.request);
    const { token } = await requireHost(event, publicId);
    const id = form.get('id');
    const text = form.get('place');
    const place = typeof text === 'string' && text ? parseCount(text) : null;
    if (!isUuid(id) || place === null) error(400);
    const { retentionDays } = readConfig();
    const right = { publicId, token, retentionDays };
    const moved = await moveQuestion(getDatabase(), right, id, place);
    if (!moved) error(404);
    if (moved === 'closed') return fail(409, { closed: true });
    if (typeof moved !== 'string') rememberToken(event, 'host', token, moved);
    redirect(303, `/e/${publicId}/host/questions`);
  }
};
