import { randomUUID } from 'node:crypto';
import { error, fail } from '@sveltejs/kit';
import { readHousehold, valueOf } from '#lib/server/assignment-page.ts';
import { readForm } from '#lib/server/body.ts';
import { listOpen } from '#lib/server/db/assignments.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { addGuest } from '#lib/server/db/guests.ts';
import { eventDates } from '#lib/event-facts.ts';
import { may } from '#lib/event-rules.ts';
import { dateState, readDateState } from '#lib/server/event-state.ts';
import { readText } from '#lib/server/expected-page.ts';
import { guestFrom, readGuest } from '#lib/server/guest-form.ts';
import { finish, requirePublished } from '#lib/server/host-page.ts';
import { isUuid } from '#lib/uuid.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const { hosted } = await requirePublished(event);
  const open = await listOpen(getDatabase(), hosted.id);
  // Only the ID, never a name. Somebody else may have entered this household in the meantime.
  const wanted = event.url.searchParams.get('household');
  const chosen = open.find(({ id }) => id === wanted);
  return {
    /** Nobody of them has responded yet, as far as the host has said. */
    open: open.map(({ id, people }) => ({ id, people, value: valueOf({ id, people }) })),
    chosen: chosen && valueOf(chosen),
    /** The address names a household that can no longer be chosen. */
    isMissing: Boolean(wanted) && !chosen,
    values: chosen && guestFrom(chosen.people),
    cancelled: !may('enter', hosted.phase),
    when: eventDates(hosted.startsAt, hosted.endsAt, hosted.timezone, event.locals.locale).when,
    /** Whoever is entered has agreed to the date that the host has seen. */
    dateState: dateState(hosted),
    // Part of the form, so that sending it twice does not add the guest twice.
    key: randomUUID()
  };
};

export const actions: Actions = {
  default: async (event) => {
    const form = await readForm(event.request);
    const { right } = await requirePublished(event);
    const key = form.get('key');
    if (!isUuid(key)) error(400);
    const { input, values, problems } = readGuest(form);
    // Keeps the key, so that the corrected form still adds one guest.
    const dateOf = readDateState(form);
    const household = readText(form, 'household');
    if (!input) return fail(400, { key, dateOf, values, problems, household });
    const to = readHousehold(form);
    const result = await addGuest(getDatabase(), right, key, input, dateOf, to);
    if (!result) error(404);
    if (result === 'added') finish(event, 'added');
    // Without the key, the form gets a new one and adds another guest.
    const kept = result === 'different' ? undefined : key;
    // After `moved`, the page shows the date as it is now, and the form is about that from here on.
    const seen = result === 'moved' ? undefined : dateOf;
    return fail(409, { reason: result, key: kept, dateOf: seen, values, problems, household });
  }
};
