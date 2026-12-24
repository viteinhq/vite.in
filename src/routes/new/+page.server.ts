import { error, fail, redirect } from '@sveltejs/kit';
import { rememberToken } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { readConfig } from '#lib/server/config.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readClock } from '#lib/server/db/clock.ts';
import { createEventWithHostLink, findHostLink } from '#lib/server/db/host-links.ts';
import { continueForm, rememberForm } from '#lib/server/draft-form.ts';
import { readEvent, timeZones } from '#lib/server/event-form.ts';
import { isToken, newToken } from '#lib/server/token.ts';
import { THEMES } from '#lib/ui/themes.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  if (event.request.method !== 'POST') await continueForm(event);
  return {
    // Part of the form, so that sending it again changes the same draft instead of adding another.
    token: newToken(),
    timeZones: timeZones(),
    retentionDays: readConfig().retentionDays
  };
};

export const actions: Actions = {
  /** Stores a draft and leads to its preview. The same form again changes the draft. */
  default: async (event) => {
    const form = await readForm(event.request);
    const token = form.get('token');
    if (!isToken(token)) error(400);
    const { input, values, problems } = readEvent(form, await readClock(getDatabase()));
    const stored = input
      ? await createEventWithHostLink(
          getDatabase(),
          { ...input, theme: THEMES[0], status: 'draft' },
          token,
          readConfig().retentionDays
        )
      : await findHostLink(getDatabase(), token);
    if (input && !stored) error(404);
    // An old form changes nothing here, so its problems do not matter either.
    if (stored && stored.status !== 'draft') {
      rememberToken(event, 'host', token, stored);
      redirect(303, `/e/${stored.publicId}/host`);
    }
    // Keeps the token, so that the corrected form still belongs to the same event.
    if (!input || !stored) {
      return fail(400, { token, values, problems, timeZones: timeZones(values.timeZone) });
    }
    rememberToken(event, 'host', token, stored);
    rememberForm(event, token);
    redirect(303, `/e/${stored.publicId}/host/preview`);
  }
};
