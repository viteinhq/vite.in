import type { RequestEvent } from '@sveltejs/kit';
import { eventFacts } from '#lib/event-facts.ts';
import { eventNews } from '#lib/event-news.ts';
import { may } from '#lib/event-rules.ts';
import { formatEventDate } from '#lib/event-time.ts';
import { matchLocale } from '#lib/locale.ts';
import { m } from '#lib/paraglide/messages.js';
import { baseLocale } from '#lib/paraglide/runtime.js';
import { pictureOf } from '#lib/picture.ts';
import { designOf } from '#lib/ui/themes.ts';
import { getDatabase } from './db/client.ts';
import type { findInvitation } from './db/events.ts';
import { findPicture } from './db/pictures.ts';
import { findPreview } from './db/previews.ts';
import { findQuestions } from './db/questions.ts';
import { dateState } from './event-state.ts';
import { readyPreview } from './ready-previews.ts';

// What the open invitation and the one of a household show alike.

type Invitation = NonNullable<Awaited<ReturnType<typeof findInvitation>>>;

/**
 * What chats show for the link. Everybody in the chat sees it, also after somebody has passed the
 * link on. So it says when the event is and who invites, but nothing about the place, and nothing of
 * the description. It has the language of the event, whoever asks for it. It is the same for a
 * personal link, so it never names a guest. It says that the event is
 * cancelled, but not why.
 */
async function previewOf({ url }: RequestEvent, publicId: string, event: Invitation) {
  const locale = matchLocale(event.locale) ?? baseLocale;
  const date = formatEventDate(event.startsAt, event.timezone, locale);
  const stored = await findPreview(getDatabase(), publicId);
  const image = stored
    ? `/e/${publicId}/preview/${stored.id}.jpg`
    : readyPreview(designOf(event.theme, event.themeVariant));
  const say = (text: string) =>
    event.phase === 'cancelled' ? m.preview_cancelled({ text }, { locale }) : text;
  return {
    title: say(event.title),
    description: say(m.preview_description({ date, host: event.hostName }, { locale })),
    url: `${url.origin}/e/${publicId}`,
    image: new URL(image, url.origin).href
  };
}

/** The invitation itself, in the language of the visitor, and what its form asks. */
export const invitationView = async (
  event: RequestEvent,
  publicId: string,
  invitation: Invitation
) => ({
  facts: eventFacts(invitation, event.locals.locale),
  news: eventNews(invitation, event.locals.locale),
  cancelled: invitation.phase === 'cancelled',
  offersCalendar: may('calendar', invitation.phase),
  /** Part of every form about the date. */
  dateState: dateState(invitation),
  design: designOf(invitation.theme, invitation.themeVariant),
  preview: await previewOf(event, publicId, invitation),
  picture: pictureOf(publicId, await findPicture(getDatabase(), publicId)),
  questions: await findQuestions(getDatabase(), publicId)
});
