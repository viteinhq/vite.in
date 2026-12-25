import { error, fail, redirect } from '@sveltejs/kit';
import { formatDay } from '#lib/deadline.ts';
import { eventFacts } from '#lib/event-facts.ts';
import { toLocal } from '#lib/event-time.ts';
import { countPeople } from '#lib/response.ts';
import { hostToken, requireHost } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { listResponses, pauseResponses } from '#lib/server/db/host-links.ts';
import { findOwnPicture } from '#lib/server/db/pictures.ts';
import { listQuestions } from '#lib/server/db/questions.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** Nothing here needs scripts, and without them the page does not contain all responses twice. */
export const csr = false;

export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const { token, hosted } = await requireHost(event, publicId);
  if (hosted.status === 'draft') redirect(303, `/e/${publicId}/host/preview`);
  const responses = await listResponses(getDatabase(), hosted.id);
  const { origin } = event.url;
  const { locale } = event.locals;
  const { rsvpDate, silenceMeans, startsAt, timezone, open, paused } = hosted;
  const yearOfEvent = toLocal(startsAt, timezone).date.slice(0, 4);
  return {
    facts: eventFacts(hosted, locale),
    editable: hosted.editable,
    /** Its page leads to the form while there is something to change or to remove. */
    hasImagePage: hosted.editable || !!(await findOwnPicture(getDatabase(), hosted.id)),
    open,
    paused,
    deadline: rsvpDate && {
      date: formatDay(rsvpDate, locale, yearOfEvent),
      silenceIsNo: silenceMeans === 'no'
    },
    questions: await listQuestions(getDatabase(), hosted.id),
    responses,
    totals: countPeople(responses),
    invitation: `${origin}/e/${publicId}`,
    /** Only for this host. The database does not know it. */
    link: `${origin}/h/${token}`
  };
};

/** Closes the responses or opens them again. */
async function pause(event: RequestEvent, paused: boolean) {
  // Has no fields, but the same limits as every other form.
  await readForm(event.request);
  const publicId = event.params.public_id;
  const token = hostToken(event);
  const result = token && (await pauseResponses(getDatabase(), publicId, token, paused));
  if (!result) error(404);
  // The page explains it, because `open` is false now.
  if (result === 'ended') return fail(409, { ended: true });
  // The browser moves to the line with the state and focuses it. The line follows from the database.
  redirect(303, `/e/${publicId}/host#state`);
}

export const actions: Actions = {
  close: (event) => pause(event, true),
  reopen: (event) => pause(event, false)
};
