import { error, fail, redirect } from '@sveltejs/kit';
import { toLocal } from '#lib/event-time.ts';
import { readEventValues } from '#lib/event.ts';
import { may } from '#lib/event-rules.ts';
import { readCheckbox } from '#lib/form-text.ts';
import { rememberToken } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { readConfig } from '#lib/server/config.ts';
import { copyHostedEvent } from '#lib/server/copy-event.ts';
import { codeProblem, createWait, mayCreate } from '#lib/server/create-access.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readClock } from '#lib/server/db/clock.ts';
import { findCopy, findPictureKey } from '#lib/server/db/copies.ts';
import { countExpected } from '#lib/server/db/expected.ts';
import { readStart } from '#lib/server/event-form.ts';
import { requirePublished, tellCopied } from '#lib/server/host-page.ts';
import { isToken, newToken } from '#lib/server/token.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** Nothing here needs scripts. */
export const csr = false;

/** Shows what a copy takes over, and asks for its start. */
export const load: PageServerLoad = async (event) => {
  const { hosted } = await requirePublished(event);
  const needsCode = !mayCreate(event);
  return {
    title: hosted.title,
    timeZone: hosted.timezone,
    startTime: toLocal(hosted.startsAt, hosted.timezone).time,
    /** How many names would come along. */
    people: await countExpected(getDatabase(), hosted.id),
    // Part of the form, so that sending it again leads to the same copy instead of adding another.
    token: newToken(),
    needsCode,
    /** For how many minutes nobody can enter the code. */
    wait: needsCode ? createWait() : 0,
    operator: readConfig().operator
  };
};

type Hosted = Awaited<ReturnType<typeof requirePublished>>['hosted'];

/**
 * Leads to the event that this form has created, if there is one. It stays as it is. As long as
 * nobody has changed it, its form says what the host has to look at.
 */
async function continueCopy(event: RequestEvent, source: Hosted, token: string): Promise<void> {
  const copy = await findCopy(getDatabase(), token);
  if (!copy) return;
  rememberToken(event, 'host', token, copy);
  const hostPage = `/e/${copy.publicId}/host`;
  if (copy.status !== 'draft') redirect(303, hostPage);
  if (copy.isUntouched) {
    const hadPicture = (await findPictureKey(getDatabase(), source.id)) !== undefined;
    tellCopied(event, copy.publicId, {
      silence: source.silenceMeans === 'no',
      restricted: !copy.openReplies,
      picture: hadPicture && copy.pictures === 0
    });
  }
  redirect(303, `${hostPage}/edit`);
}

export const actions: Actions = {
  /** Creates a draft from the event and leads to its form. */
  default: async (event) => {
    const form = await readForm(event.request);
    const { right, hosted } = await requirePublished(event);
    const token = form.get('token');
    if (!isToken(token)) error(400);
    // An old form changes nothing here, so neither its problems nor the code matter.
    await continueCopy(event, hosted, token);
    if (!may('copy', hosted.phase)) redirect(303, `/e/${right.publicId}/host`);

    const { startDate, startTime } = readEventValues(form);
    const withGuests = readCheckbox(form, 'guests') ?? false;
    const now = await readClock(getDatabase());
    const start = readStart({ startDate, startTime }, hosted.timezone, now);
    const problem = start instanceof Date ? undefined : start;
    // Keeps the token, so that the corrected form still creates only one copy.
    const values = { token, startDate, startTime, withGuests, problem };
    if (!mayCreate(event)) {
      const wrong = codeProblem(event, form);
      if (wrong) return fail(wrong.status, { ...values, code: wrong.code });
    }
    if (!(start instanceof Date)) return fail(400, { ...values, code: undefined });

    const { retentionDays } = readConfig();
    const input = { token, startsAt: start, withGuests };
    const result = await copyHostedEvent(hosted.id, { ...right, retentionDays }, input);
    if (!result) error(404);
    if (result === 'closed') redirect(303, `/e/${right.publicId}/host`);
    await continueCopy(event, hosted, token);
    // The token belongs to a link that is no longer valid.
    error(404);
  }
};
