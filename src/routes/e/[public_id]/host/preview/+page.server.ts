import { error, fail, redirect } from '@sveltejs/kit';
import { eventFacts } from '#lib/event-facts.ts';
import { formatEventDate } from '#lib/event-time.ts';
import { publicUntil } from '#lib/event.ts';
import { matchLocale } from '#lib/locale.ts';
import { pictureOf } from '#lib/picture.ts';
import { hostToken, rememberToken, requireHost } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { readConfig } from '#lib/server/config.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { countWithoutLink } from '#lib/server/db/guest-links.ts';
import { publishEvent } from '#lib/server/db/host-links.ts';
import { findOwnPicture } from '#lib/server/db/pictures.ts';
import { renewPreview } from '#lib/server/previews.ts';
import { designOf } from '#lib/ui/themes.ts';
import type { Actions, PageServerLoad } from './$types';

/** Shows a draft as guests will see it. */
export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const { token, hosted } = await requireHost(event, publicId);
  if (hosted.status !== 'draft') redirect(303, `/e/${publicId}/host`);
  const { locale } = event.locals;
  // Guests get the language of the event, while the rest of this page follows the host.
  const invitationLocale = matchLocale(hosted.locale) ?? locale;
  const { retentionDays } = readConfig();
  return {
    facts: eventFacts(
      { ...hosted, deleteAfter: publicUntil(hosted, retentionDays) },
      invitationLocale
    ),
    invitationLocale,
    invitationDesign: designOf(hosted.theme, hosted.themeVariant),
    picture: pictureOf(publicId, await findOwnPicture(getDatabase(), hosted.id)),
    draftUntil: formatEventDate(hosted.deleteAfter, hosted.timezone, locale),
    /** Only people with a personal link will be able to respond. */
    restricted: hosted.openReplies ? undefined : await countWithoutLink(getDatabase(), hosted.id),
    /** Only for this host. The database does not know it. */
    link: `${event.url.origin}/h/${token}`
  };
};

export const actions: Actions = {
  /** Publishes the draft. A second form changes nothing and leads to the same page. */
  default: async (event) => {
    // Has no fields, but the same limits as every other form.
    await readForm(event.request);
    const publicId = event.params.public_id;
    const token = hostToken(event);
    const { retentionDays } = readConfig();
    const published = token && (await publishEvent(getDatabase(), publicId, token, retentionDays));
    if (!published) error(404);
    if (published === 'past') return fail(400, { past: true });
    rememberToken(event, 'host', token, published);
    await renewPreview(published);
    redirect(303, `/e/${publicId}/host`);
  }
};
