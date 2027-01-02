import { error } from '@sveltejs/kit';
import { may } from '#lib/event-rules.ts';
import { requireHost } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readListWithLinks, revokeLinks, setOpenReplies } from '#lib/server/db/guest-links.ts';
import { requireRight, resultOf } from '#lib/server/expected-page.ts';
import { finish, takeDone } from '#lib/server/host-page.ts';
import { atLimit, MAX_LINKS, stateOfLinks } from '#lib/server/personal-state.ts';
import { newToken } from '#lib/server/token.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** Nothing here needs scripts. */
export const csr = false;

/** The personal links of all households. Also for a draft, which has none yet. */
export const load: PageServerLoad = async (event) => {
  const { hosted } = await requireHost(event, event.params.public_id);
  const { households, links, revoked } = await readListWithLinks(getDatabase(), hosted.id);
  const retired = atLimit(links);
  return {
    phase: hosted.phase,
    canCreate: may('link', hosted.phase),
    canRestrict: may('restrict', hosted.phase),
    openReplies: hosted.openReplies,
    households: households.length,
    without: households.filter(({ id }) => !links.has(id)).length,
    /** How many households lose their oldest link when all get another one. */
    retired: retired.length,
    max: MAX_LINKS,
    hasLinks: links.size > 0,
    /** What the host sees before all households get a link. */
    state: stateOfLinks(households, retired, revoked),
    // The links follow from it, so that sending the form twice creates them once.
    key: newToken(),
    done: takeDone(event, 'personal')
  };
};

async function restrict(event: RequestEvent, openReplies: boolean): Promise<never> {
  // Has no fields, but the same limits as every other form.
  await readForm(event.request);
  const right = await requireRight(event);
  const result = resultOf(event, await setOpenReplies(getDatabase(), right, openReplies));
  if (result === 'closed') finish(event, 'closed', 'personal');
  finish(event, openReplies ? 'reopened' : 'restricted', 'personal');
}

export const actions: Actions = {
  /** From now on, only people with a personal link can respond. */
  restrict: (event) => restrict(event, false),
  reopen: (event) => restrict(event, true),
  /** Revokes all of them at once. Twice does no harm. */
  revoke: async (event) => {
    await readForm(event.request);
    const right = await requireRight(event);
    if (!(await revokeLinks(getDatabase(), right))) error(404);
    finish(event, 'revoked', 'personal');
  }
};
