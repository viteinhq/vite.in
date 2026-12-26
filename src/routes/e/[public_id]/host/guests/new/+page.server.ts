import { randomUUID } from 'node:crypto';
import { error, fail } from '@sveltejs/kit';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { addGuest } from '#lib/server/db/guests.ts';
import { readGuest } from '#lib/server/guest-form.ts';
import { finish, requirePublished } from '#lib/server/host-page.ts';
import { isUuid } from '#lib/uuid.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const { hosted } = await requirePublished(event);
  return {
    cancelled: hosted.status === 'cancelled',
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
    if (!input) return fail(400, { key, values, problems });
    const result = await addGuest(getDatabase(), right, key, input);
    if (!result) error(404);
    if (result === 'added') finish(event, 'added');
    // Without the key, the form gets a new one and adds another guest.
    const kept = result === 'different' ? undefined : key;
    return fail(409, { reason: result, key: kept, values, problems });
  }
};
