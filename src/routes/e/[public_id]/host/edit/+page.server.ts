import { error, fail, redirect } from '@sveltejs/kit';
import { formatEventDate } from '#lib/event-time.ts';
import type { EventValues } from '#lib/event.ts';
import { pictureOf } from '#lib/picture.ts';
import { rememberToken, requireHost } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { readConfig } from '#lib/server/config.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readClock } from '#lib/server/db/clock.ts';
import { canReinstate, changeHostedEvent } from '#lib/server/db/host-links.ts';
import { findOwnPicture } from '#lib/server/db/pictures.ts';
import { eventDifferences } from '#lib/server/event-differences.ts';
import { eventState, readEventState } from '#lib/server/event-state.ts';
import { eventValues, movingDeadline, readEvent, timeZones } from '#lib/server/event-form.ts';
import { takeCopied } from '#lib/server/host-page.ts';
import { renewPreview } from '#lib/server/previews.ts';
import type { Actions, PageServerLoad } from './$types';

/** Shows a draft or, until it starts, a published event as a form. */
export const load: PageServerLoad = async (event) => {
  const publicId = event.params.public_id;
  const { hosted } = await requireHost(event, publicId);
  const values = eventValues(hosted);
  return {
    editable: hosted.editable,
    cancelled: hosted.phase === 'cancelled',
    canReinstate: canReinstate(hosted),
    /** What the form is about. */
    state: eventState(hosted),
    movingDeadline: movingDeadline(values),
    /** Part of the form, so that one for the draft never changes a published event. */
    of: hosted.status === 'draft' ? ('draft' as const) : ('published' as const),
    values,
    timeZones: timeZones(values.timeZone),
    picture: pictureOf(publicId, await findOwnPicture(getDatabase(), hosted.id)),
    retentionDays: readConfig().retentionDays,
    /** Right after the host has made it out of another event. */
    copied: takeCopied(event, publicId),
    draftUntil: formatEventDate(hosted.deleteAfter, hosted.timezone, event.locals.locale)
  };
};

/** What the form does not have stays as it is, also in the corrected form. */
const complete = (values: EventValues, stored: EventValues): EventValues => ({
  ...values,
  theme: values.theme ?? stored.theme,
  themeVariant: values.themeVariant ?? stored.themeVariant,
  highlight: values.highlight ?? stored.highlight,
  rsvpDate: values.rsvpDate ?? stored.rsvpDate,
  silenceMeans: values.silenceMeans ?? stored.silenceMeans,
  allowMaybe: values.allowMaybe ?? stored.allowMaybe
});

export const actions: Actions = {
  default: async (event) => {
    const publicId = event.params.public_id;
    const form = await readForm(event.request);
    const { token, hosted } = await requireHost(event, publicId);
    const of = form.get('of');
    if (of !== 'draft' && of !== 'published') error(400);
    const hostPage = `/e/${publicId}/host`;
    if (of === 'draft' && hosted.status !== 'draft') redirect(303, hostPage);
    const now = await readClock(getDatabase());
    const { input, values, problems, movingDeadline: moving } = readEvent(form, now, hosted);
    /** Shows what is stored now beside what the host has entered. */
    const compare = async (reason: 'closed' | 'outdated') => {
      const { hosted } = await requireHost(event, publicId);
      const stored = eventValues(hosted);
      // With the day that the deadline has moved to, because that is what would be stored.
      const rsvpDate = input?.rsvpDate ?? values.rsvpDate;
      const entered = complete({ ...values, rsvpDate }, stored);
      const differences = eventDifferences(stored, entered, event.locals.locale);
      return fail(409, {
        // From the same reading as the differences, so that the next form is about what they show.
        state: eventState(hosted),
        movingDeadline: moving,
        ...{ reason, differences, values: entered, timeZones: timeZones(values.timeZone) }
      });
    };
    // The page explains it, because `editable` is false now. It shows no form any more.
    if (!hosted.editable) return compare('closed');
    const state = readEventState(form);
    if (!input) {
      // Keeps the state, so that the corrected form is still about what the host has seen.
      const kept = complete(values, eventValues(hosted));
      return fail(400, {
        ...{ state, movingDeadline: moving, values: kept, problems },
        timeZones: timeZones(values.timeZone)
      });
    }
    const { retentionDays } = readConfig();
    // Checks everything once more, because the event may have changed in the meantime.
    const changed = await changeHostedEvent(
      getDatabase(),
      publicId,
      token,
      input,
      of,
      state,
      retentionDays
    );
    if (!changed) error(404);
    if (changed === 'published') redirect(303, hostPage);
    if (changed === 'closed' || changed === 'outdated') return compare(changed);
    rememberToken(event, 'host', token, changed);
    await renewPreview(changed);
    redirect(303, changed.status === 'draft' ? `${hostPage}/preview` : hostPage);
  }
};
