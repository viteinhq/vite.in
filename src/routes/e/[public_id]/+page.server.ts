import { error, fail, redirect } from '@sveltejs/kit';
import { eventFacts } from '#lib/event-facts.ts';
import { formatEventDate } from '#lib/event-time.ts';
import { matchLocale } from '#lib/locale.ts';
import { m } from '#lib/paraglide/messages.js';
import { baseLocale } from '#lib/paraglide/runtime.js';
import { pictureOf } from '#lib/picture.ts';
import { companionLimit, statusChoices } from '#lib/response-rules.ts';
import { guestToken, hostToken, rememberToken, renewAccess } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { findInvitation } from '#lib/server/db/events.ts';
import { findHostedEvent } from '#lib/server/db/host-links.ts';
import { findPicture } from '#lib/server/db/pictures.ts';
import { findPreview } from '#lib/server/db/previews.ts';
import { findQuestions } from '#lib/server/db/questions.ts';
import { createResponse, hasResponse } from '#lib/server/db/responses.ts';
import { readyPreview } from '#lib/server/ready-previews.ts';
import { readResponse } from '#lib/server/response-form.ts';
import { isToken, newToken } from '#lib/server/token.ts';
import { designOf } from '#lib/ui/themes.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/**
 * What chats show for the link. Everybody in the chat sees it, also after somebody has passed the
 * link on. So it says when the event is and who invites, but nothing about the place, and nothing of
 * the description. It has the language of the event, whoever asks for it.
 */
async function previewOf(
  { url }: RequestEvent,
  publicId: string,
  event: NonNullable<Awaited<ReturnType<typeof findInvitation>>>
) {
  const locale = matchLocale(event.locale) ?? baseLocale;
  const date = formatEventDate(event.startsAt, event.timezone, locale);
  const stored = await findPreview(getDatabase(), publicId);
  const image = stored
    ? `/e/${publicId}/preview/${stored.id}.jpg`
    : readyPreview(designOf(event.theme, event.themeVariant));
  return {
    title: event.title,
    description: m.preview_description({ date, host: event.hostName }, { locale }),
    url: `${url.origin}/e/${publicId}`,
    image: new URL(image, url.origin).href
  };
}

/** Shows the view of the guests, also to the host. */
export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const found = await findInvitation(getDatabase(), publicId);
  if (!found) {
    const token = hostToken(event);
    const hosted = token && (await findHostedEvent(getDatabase(), publicId, token));
    if (hosted && hosted.status === 'draft') redirect(303, `/e/${publicId}/host/preview`);
    error(404);
  }
  const { open, full, paused, deleteAfter } = found;
  await renewAccess(event, { publicId, deleteAfter });
  const guest = guestToken(event);
  return {
    facts: eventFacts(found, event.locals.locale),
    design: designOf(found.theme, found.themeVariant),
    preview: await previewOf(event, publicId, found),
    picture: pictureOf(publicId, await findPicture(getDatabase(), publicId)),
    maxCompanions: companionLimit(found),
    choices: statusChoices(found),
    questions: await findQuestions(getDatabase(), publicId),
    open,
    full,
    paused,
    /** This visitor has already responded, on this device. */
    responded: guest !== undefined && (await hasResponse(getDatabase(), publicId, guest)),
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
    const { input, values, problems } = readResponse(
      form,
      await findQuestions(getDatabase(), publicId)
    );
    // Keeps the token, so that the corrected form still belongs to the same response.
    if (!input) return fail(400, { token, values, problems });

    const response = await createResponse(getDatabase(), publicId, token, input);
    if (!response) error(404);
    if (response === 'crowded') {
      return fail(400, { token, values, problems: { ...problems, companions: true as const } });
    }
    if (response === 'unavailable') {
      return fail(400, {
        token,
        values,
        problems: { ...problems, status: 'unavailable' as const }
      });
    }
    if (response === 'unanswered') {
      // The host has changed the questions a moment ago.
      const again = readResponse(form, await findQuestions(getDatabase(), publicId));
      return fail(400, { token, values: again.values, problems: again.problems });
    }
    // The page explains it, because it shows the state of the event as it is now.
    if (response === 'closed' || response === 'paused' || response === 'full') {
      return fail(409, { token, values, problems });
    }
    // Without the token, so that the form gets a new one and belongs to a new response.
    if (response === 'different') return fail(409, { used: true, values, problems });
    rememberToken(event, 'guest', token, { publicId, deleteAfter: response.deleteAfter });
    redirect(303, `/e/${publicId}/reply`);
  }
};
