import { error } from '@sveltejs/kit';
import { readPairs, writePairs } from '#lib/server/assignment-page.ts';
import { readForm } from '#lib/server/body.ts';
import { confirmCertain, listCertain } from '#lib/server/db/assignments.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readText } from '#lib/server/expected-page.ts';
import { finish, requirePublished } from '#lib/server/host-page.ts';
import type { Actions, PageServerLoad } from './$types';

/** Nothing here needs scripts, and without them the page does not contain everything twice. */
export const csr = false;

/** Shows all responses whose household is certain, whatever page of the list they are on. */
export const load: PageServerLoad = async (event) => {
  const { hosted } = await requirePublished(event);
  const certain = await listCertain(getDatabase(), hosted.id);
  return {
    certain: certain.map(({ id, guestName, household: { people } }) => ({
      ...{ id, guestName, people }
    })),
    pairs: writePairs(
      certain.map(({ id, household }) => ({ response: id, household: household.id }))
    )
  };
};

export const actions: Actions = {
  /** Assigns what the page has shown, as long as it is still certain. Twice does no harm. */
  default: async (event) => {
    const form = await readForm(event.request);
    const { right } = await requirePublished(event);
    const pairs = readPairs(readText(form, 'pairs') ?? '');
    if (!pairs) error(400);
    const result = await confirmCertain(getDatabase(), right, pairs);
    if (!result) error(404);
    finish(event, result === 'all' ? 'assigned' : 'assigned_some');
  }
};
