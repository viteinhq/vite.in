import { error, fail, redirect } from '@sveltejs/kit';
import { pictureOf } from '#lib/picture.ts';
import { rememberToken, requireHost } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { readConfig } from '#lib/server/config.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readClock } from '#lib/server/db/clock.ts';
import { changeHostedEvent } from '#lib/server/db/host-links.ts';
import { findOwnPicture } from '#lib/server/db/pictures.ts';
import { eventValues, readEvent, timeZones } from '#lib/server/event-form.ts';
import { renewPreview } from '#lib/server/previews.ts';
import type { Actions, PageServerLoad } from './$types';

/** Shows a draft or, until it starts, a published event as a form. */
export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const { hosted } = await requireHost(event, publicId);
  const values = eventValues(hosted);
  return {
    editable: hosted.editable,
    /** Part of the form, so that one for the draft never changes a published event. */
    of: hosted.status === 'draft' ? ('draft' as const) : ('published' as const),
    values,
    timeZones: timeZones(values.timeZone),
    picture: pictureOf(publicId, await findOwnPicture(getDatabase(), hosted.id)),
    retentionDays: readConfig().retentionDays
  };
};

/** The page explains it, because `editable` is false now. It shows no form any more. */
const NOTHING = { values: undefined, problems: undefined, timeZones: undefined };

export const actions: Actions = {
  default: async (event) => {
    const publicId = event.params.public_id;
    const form = await readForm(event.request);
    const { token, hosted } = await requireHost(event, publicId);
    const of = form.get('of');
    if (of !== 'draft' && of !== 'published') error(400);
    const hostPage = `/e/${publicId}/host`;
    if (of === 'draft' && hosted.status !== 'draft') redirect(303, hostPage);
    if (!hosted.editable) return fail(409, NOTHING);

    const { input, values, problems } = readEvent(
      form,
      await readClock(getDatabase()),
      hosted.rsvpDate
    );
    if (!input) {
      // What the form does not have stays as it is, also in the corrected form.
      const stored = eventValues(hosted);
      const kept = {
        ...values,
        theme: values.theme ?? stored.theme,
        themeVariant: values.themeVariant ?? stored.themeVariant,
        highlight: values.highlight ?? stored.highlight,
        rsvpDate: values.rsvpDate ?? stored.rsvpDate,
        silenceMeans: values.silenceMeans ?? stored.silenceMeans,
        allowMaybe: values.allowMaybe ?? stored.allowMaybe
      };
      return fail(400, { values: kept, problems, timeZones: timeZones(values.timeZone) });
    }
    const { retentionDays } = readConfig();
    // Checks everything once more, because the event may have changed in the meantime.
    const changed = await changeHostedEvent(
      getDatabase(),
      publicId,
      token,
      input,
      of,
      retentionDays
    );
    if (!changed) error(404);
    if (changed === 'published') redirect(303, hostPage);
    if (changed === 'closed') return fail(409, NOTHING);
    rememberToken(event, 'host', token, changed);
    await renewPreview(changed);
    redirect(303, changed.status === 'draft' ? `${hostPage}/preview` : hostPage);
  }
};
