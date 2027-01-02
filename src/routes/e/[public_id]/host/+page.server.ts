import { error, fail, redirect } from '@sveltejs/kit';
import { eventFacts } from '#lib/event-facts.ts';
import { may } from '#lib/event-rules.ts';
import { matchLocale } from '#lib/locale.ts';
import { hostToken, requireHost } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { countRepeated } from '#lib/server/db/assignments.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { countExpected } from '#lib/server/db/expected.ts';
import { countWithoutLink } from '#lib/server/db/guest-links.ts';
import { listCrowded, readNumbers } from '#lib/server/db/guests.ts';
import { canReinstate, pauseResponses } from '#lib/server/db/host-links.ts';
import { findOwnPicture } from '#lib/server/db/pictures.ts';
import { findPreview } from '#lib/server/db/previews.ts';
import { deadlineOfHost } from '#lib/server/host-page.ts';
import { canShow } from '#lib/server/previews.ts';
import { shareText, tidingsOf, tidingsText } from '#lib/share.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** How many guests with too many companions the page names. */
const MAX_NAMED = 20;

export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const { token, hosted } = await requireHost(event, publicId);
  if (hosted.status === 'draft') redirect(303, `/e/${publicId}/host/preview`);
  const { origin } = event.url;
  const { locale } = event.locals;
  // Guests read the message, so it has their language and not the one of the host.
  const invitationLocale = matchLocale(hosted.locale) ?? locale;
  const numbers = await readNumbers(getDatabase(), hosted.id);
  const { yes, maybe } = numbers.unconfirmed;
  const tidings = tidingsOf(
    hosted,
    yes.adults + yes.children + maybe.adults + maybe.children === 0
  );
  const crowded = await listCrowded(getDatabase(), hosted);
  return {
    facts: eventFacts(hosted, locale),
    editable: hosted.editable,
    /** Its page leads to the form while there is something to change or to remove. */
    hasImagePage: hosted.editable || !!(await findOwnPicture(getDatabase(), hosted.id)),
    open: hosted.open,
    cancelled: hosted.phase === 'cancelled',
    cancelMessage: hosted.cancelMessage,
    canCancel: may('cancel', hosted.phase),
    canReinstate: canReinstate(hosted),
    /** What the host has to tell the guests, because the app does not. */
    tidings: tidings && tidingsText(tidings, hosted, invitationLocale, token),
    maxCompanions: hosted.maxCompanions,
    crowded: { guests: crowded.slice(0, MAX_NAMED), more: Math.max(0, crowded.length - MAX_NAMED) },
    paused: hosted.paused,
    deadline: deadlineOfHost(hosted, locale),
    ...numbers,
    repeated: await countRepeated(getDatabase(), hosted.id),
    invitation: `${origin}/e/${publicId}`,
    invitationLocale,
    message: shareText(hosted, invitationLocale, token, hosted.openReplies ? 'open' : 'view'),
    /** Only people with a personal link can respond, and some households may have none. */
    restricted: hosted.openReplies ? undefined : await countWithoutLink(getDatabase(), hosted.id),
    token,
    hasPreview: !!(await findPreview(getDatabase(), publicId)),
    canRetry: hosted.editable && canShow(hosted),
    canCopy: may('copy', hosted.phase),
    /** The start has passed, also of a cancelled event. */
    isOver: !hosted.startsLater,
    hasList: !hosted.startsLater && (await countExpected(getDatabase(), hosted.id)) > 0,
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
