import { error, fail, redirect } from '@sveltejs/kit';
import { rememberToken } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { readConfig } from '#lib/server/config.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readClock } from '#lib/server/db/clock.ts';
import { createEventWithHostLink } from '#lib/server/db/host-links.ts';
import { readEvent, timeZones } from '#lib/server/event-form.ts';
import { isToken, newToken } from '#lib/server/token.ts';
import { THEMES } from '#lib/ui/themes.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
  // Part of the form, so that sending it twice does not create two events.
  token: newToken(),
  timeZones: timeZones()
});

export const actions: Actions = {
  /** Publishes a new event and leads the host to its page. */
  default: async (event) => {
    const form = await readForm(event.request);
    const token = form.get('token');
    if (!isToken(token)) error(400);
    const { input, values, problems } = readEvent(form, await readClock(getDatabase()));
    // Keeps the token, so that the corrected form still belongs to the same event.
    if (!input) {
      return fail(400, { token, values, problems, timeZones: timeZones(values.timeZone) });
    }
    const created = await createEventWithHostLink(
      getDatabase(),
      { ...input, theme: THEMES[0], locale: event.locals.locale, status: 'published' },
      token,
      readConfig().retentionDays
    );
    if (!created) error(404);
    rememberToken(event, 'host', token, created);
    redirect(303, `/e/${created.publicId}/host`);
  }
};
