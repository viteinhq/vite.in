import { error, fail, redirect } from '@sveltejs/kit';
import { eventFacts } from '#lib/event-facts.ts';
import { may } from '#lib/event-rules.ts';
import { MAX_CANCEL_MESSAGE } from '#lib/event.ts';
import { characters, cut, isVisible, readLines } from '#lib/form-text.ts';
import { hostToken } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { readConfig } from '#lib/server/config.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { cancelEvent, canReinstate, reinstateEvent } from '#lib/server/db/host-links.ts';
import { requirePublished } from '#lib/server/host-page.ts';
import { renewPreview } from '#lib/server/previews.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** Only asks: whether to cancel the event or, once it is cancelled, whether to take that back. */
export const load: PageServerLoad = async (event) => {
  const { hosted } = await requirePublished(event);
  return {
    facts: eventFacts(hosted, event.locals.locale),
    cancelled: hosted.phase === 'cancelled',
    message: hosted.cancelMessage,
    canCancel: may('cancel', hosted.phase),
    canReinstate: canReinstate(hosted)
  };
};

/** What the form gives the right to. */
function rightOf(event: RequestEvent) {
  const token = hostToken(event);
  if (!token) error(404);
  const { public_id: publicId } = event.params;
  return { publicId, token, retentionDays: readConfig().retentionDays };
}

export const actions: Actions = {
  cancel: async (event) => {
    const form = await readForm(event.request);
    const right = rightOf(event);
    const message = readLines(form, 'message');
    if (characters(message) > MAX_CANCEL_MESSAGE) {
      // Somebody without the right to it learns nothing from this answer.
      await requirePublished(event);
      return fail(400, { message: cut(message, 2 * MAX_CANCEL_MESSAGE), reason: 'long' });
    }
    const text = isVisible(message) ? message : null;
    const result = await cancelEvent(getDatabase(), right, text);
    if (!result) error(404);
    // The page explains it, because it shows how things are now.
    if (result === 'over') return fail(409, { message, reason: 'over' });
    // Another device was faster, with another message.
    if (result.cancelMessage !== text) return fail(409, { message, reason: 'already' });
    redirect(303, `/e/${right.publicId}/host`);
  },
  reinstate: async (event) => {
    // Has no fields, but the same limits as every other form.
    await readForm(event.request);
    const right = rightOf(event);
    const result = await reinstateEvent(getDatabase(), right);
    if (!result) error(404);
    if (result === 'over') return fail(409, { message: '', reason: 'over' });
    await renewPreview(result);
    redirect(303, `/e/${right.publicId}/host`);
  }
};
