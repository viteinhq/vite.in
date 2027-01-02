import { error, fail, redirect } from '@sveltejs/kit';
import { rememberToken } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { readConfig } from '#lib/server/config.ts';
import { createWait, enterCreateCode, mayCreate } from '#lib/server/create-access.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readClock } from '#lib/server/db/clock.ts';
import { changeDraft, createEventWithHostLink, findHostLink } from '#lib/server/db/host-links.ts';
import { continueForm, formAddress, rememberForm } from '#lib/server/draft-form.ts';
import { readEvent, timeZones } from '#lib/server/event-form.ts';
import { isToken, newToken } from '#lib/server/token.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

export const load: PageServerLoad = async (event) => {
  if (event.request.method !== 'POST') await continueForm(event);
  const { retentionDays, operator } = readConfig();
  const needsCode = !mayCreate(event);
  return {
    // Part of the form, so that sending it again changes the same draft instead of adding another.
    token: newToken(),
    timeZones: needsCode ? [] : timeZones(),
    retentionDays,
    needsCode,
    /** For how many minutes nobody can enter the code. */
    wait: needsCode ? createWait() : 0,
    operator
  };
};

/**
 * Compares the code of a form. Undefined when it is right, and otherwise the problem and the status
 * of the answer. Neither ever contains what somebody has entered.
 */
function codeProblem(event: RequestEvent, form: FormData) {
  const entered = enterCreateCode(event, form);
  if (entered === 'right') return undefined;
  return { status: entered === 'locked' ? 429 : 400, code: entered };
}

export const actions: Actions = {
  /** Stores a draft and leads to its preview. The same form again changes the draft. */
  default: async (event) => {
    const form = await readForm(event.request);
    // The page that only asks for the code.
    if (form.has('code') && !form.has('token')) {
      const problem = mayCreate(event) ? undefined : codeProblem(event, form);
      if (problem) return fail(problem.status, { code: problem.code });
      redirect(303, formAddress(event));
    }
    const token = form.get('token');
    if (!isToken(token)) error(400);
    const { input, values, problems } = readEvent(form, await readClock(getDatabase()));
    const { retentionDays } = readConfig();
    const store = (write: typeof changeDraft) =>
      input
        ? write(getDatabase(), { ...input, status: 'draft' }, token, retentionDays)
        : findHostLink(getDatabase(), token);
    const isAllowed = mayCreate(event);
    let stored = await store(isAllowed ? createEventWithHostLink : changeDraft);
    // Only a form that has not stored a draft yet needs the code.
    if (!stored && !isAllowed) {
      const problem = codeProblem(event, form);
      if (problem) {
        const { status, code } = problem;
        return fail(status, {
          token,
          values,
          problems,
          timeZones: timeZones(values.timeZone),
          code
        });
      }
      if (input) stored = await store(createEventWithHostLink);
    }
    if (input && !stored) error(404);
    // An old form changes nothing here, so its problems do not matter either.
    if (stored && stored.status !== 'draft') {
      rememberToken(event, 'host', token, stored);
      redirect(303, `/e/${stored.publicId}/host`);
    }
    // Keeps the token, so that the corrected form still belongs to the same event.
    if (!input || !stored) {
      return fail(400, { token, values, problems, timeZones: timeZones(values.timeZone) });
    }
    rememberToken(event, 'host', token, stored);
    rememberForm(event, token);
    redirect(303, `/e/${stored.publicId}/host/preview`);
  }
};
