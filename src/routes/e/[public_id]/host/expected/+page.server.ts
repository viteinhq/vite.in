import { randomUUID } from 'node:crypto';
import { error, fail } from '@sveltejs/kit';
import { MAX_NAME, MAX_PEOPLE } from '#lib/expected.ts';
import { may } from '#lib/event-rules.ts';
import { formatMoment } from '#lib/event-time.ts';
import { cut } from '#lib/form-text.ts';
import { requireHost } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { addHouseholds, sizeOf } from '#lib/server/db/expected.ts';
import { readListWithLinks } from '#lib/server/db/guest-links.ts';
import { readText, requireRight, resultOf } from '#lib/server/expected-page.ts';
import { readList } from '#lib/server/expected-text.ts';
import { finish, takeDone } from '#lib/server/host-page.ts';
import { isUuid } from '#lib/uuid.ts';
import type { Actions, PageServerLoad } from './$types';

/** Nothing here needs scripts, and without them the page does not contain everything twice. */
export const csr = false;

/** Everybody whom the host expects. */
export const load: PageServerLoad = async (event) => {
  const { hosted } = await requireHost(event, event.params.public_id);
  const { households, links } = await readListWithLinks(getDatabase(), hosted.id);
  const canLink = may('link', hosted.phase);
  return {
    households: households.map(({ id, people }) => {
      const own = links.get(id);
      return {
        ...{ id, people, hasLinkPage: canLink || own !== undefined },
        /** Whether anybody has passed a link on or opened it, the app does not know. */
        links: own && {
          count: own.valid,
          time: formatMoment(own.lastAt, hosted.timezone, event.locals.locale)
        }
      };
    }),
    size: sizeOf(households),
    isDraft: hosted.status === 'draft',
    canExpect: may('expect', hosted.phase),
    // Part of the form, so that sending it twice does not add anybody twice.
    key: randomUUID(),
    done: takeDone(event, 'expected')
  };
};

/** Twice as long as the longest household. */
const MAX_TEXT = 2 * MAX_PEOPLE * (MAX_NAME + 11);

export const actions: Actions = {
  /** Adds one household at once. */
  default: async (event) => {
    const form = await readForm(event.request);
    const { hosted } = await requireHost(event, event.params.public_id);
    const key = form.get('key');
    if (!isUuid(key)) error(400);
    // The field has one line, whatever the form contains.
    const sent = (readText(form, 'household') ?? '').replace(/[\r\n\v\f\u0085\u2028\u2029]+/g, ' ');
    const { text, isLong, households, problems } = readList(sent);
    const value = cut(text, MAX_TEXT);
    // Before the names, because nobody can correct them any more. The page explains it.
    const closed = () => fail(409, { unsaved: value });
    if (!may('expect', hosted.phase)) return closed();
    const problem = isLong ? 'long' : problems[0]?.problem;
    if (problem) return fail(400, { key, value, problem });
    if (households.length === 0) return fail(400, { key, value, problem: 'missing' as const });
    const right = await requireRight(event);
    const outcome = await addHouseholds(getDatabase(), right, key, households);
    const result = resultOf(event, outcome);
    if (result === 'added') finish(event, 'added', 'expected');
    if (result === 'closed') return closed();
    if (result === 'different') return fail(409, { value, used: true });
    return fail(409, { key, value, problem: outcome?.problem?.problem ?? 'all' });
  }
};
