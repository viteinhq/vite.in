import { randomUUID } from 'node:crypto';
import { error, fail } from '@sveltejs/kit';
import type { Household } from '#lib/expected.ts';
import { may } from '#lib/event-rules.ts';
import { requireHost } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { addHouseholds, listExpected, sizeOf } from '#lib/server/db/expected.ts';
import { readText, requireRight, resultOf } from '#lib/server/expected-page.ts';
import { checkRoom, readList, repeatedNames, type ReadList } from '#lib/server/expected-text.ts';
import { finish } from '#lib/server/host-page.ts';
import { isUuid } from '#lib/uuid.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** Nothing here needs scripts, and without them the page does not contain everything twice. */
export const csr = false;

export const load: PageServerLoad = async (event) => {
  const { hosted } = await requireHost(event, event.params.public_id);
  return {
    canExpect: may('expect', hosted.phase),
    // Part of the form, so that sending it twice does not add anybody twice.
    key: randomUUID()
  };
};

/** How many problems and repeated names a page shows. */
const MAX_SHOWN = 20;

/** What the page says about a text that cannot be added. Undefined when nothing is wrong. */
function problemsOf(
  key: string,
  { text, isLong, households, problems }: ReadList,
  stored: Household[]
) {
  const room = problems.length === 0 ? checkRoom(households, sizeOf(stored)) : undefined;
  const all = room ? [room] : problems;
  const isEmpty = !isLong && households.length + problems.length === 0;
  if (!isLong && !isEmpty && all.length === 0) return undefined;
  return {
    ...{ key, text, isLong, isEmpty, problems: all.slice(0, MAX_SHOWN) },
    moreProblems: Math.max(0, all.length - MAX_SHOWN)
  };
}

/**
 * Reads the form. Every step does this again: what an earlier one has found out never comes back
 * from the browser.
 */
async function read(event: RequestEvent) {
  const form = await readForm(event.request);
  const { hosted } = await requireHost(event, event.params.public_id);
  const key = form.get('key');
  if (!isUuid(key)) error(400);
  return {
    ...{ key, list: readList(readText(form, 'list') ?? '') },
    isClosed: !may('expect', hosted.phase),
    findStored: () => listExpected(getDatabase(), hosted.id)
  };
}

const namesOf = (households: { people: { name: string }[] }[]) =>
  households.flatMap(({ people }) => people.map(({ name }) => name));

export const actions: Actions = {
  /** Shows what was recognized. Stores nothing. */
  preview: async (event) => {
    const { key, list, isClosed, findStored } = await read(event);
    if (isClosed) return fail(409, { closed: true });
    const stored = await findStored();
    const wrong = problemsOf(key, list, stored);
    if (wrong) return fail(400, { wrong });
    const repeated = repeatedNames(namesOf(list.households), namesOf(stored));
    return {
      preview: {
        ...{ key, text: list.text, households: list.households },
        repeated: repeated.slice(0, MAX_SHOWN),
        moreRepeated: Math.max(0, repeated.length - MAX_SHOWN)
      }
    };
  },

  /** Leads from the preview back to the text. */
  edit: async (event) => {
    const { key, list, isClosed } = await read(event);
    return isClosed ? fail(409, { closed: true }) : { back: { key, text: list.text } };
  },

  save: async (event) => {
    const { key, list, findStored } = await read(event);
    // Whether there is room is only known under the lock of the event, and the list may already
    // contain the households of this very form.
    const wrong = problemsOf(key, list, []);
    if (wrong) return fail(400, { wrong });
    const right = await requireRight(event);
    const result = resultOf(event, await addHouseholds(getDatabase(), right, key, list.households));
    if (result === 'added') finish(event, 'added', 'expected');
    if (result === 'closed') return fail(409, { closed: true });
    // Without the key, so that the same text can be added with a new one.
    if (result === 'different') return fail(409, { used: { text: list.text } });
    return fail(409, { wrong: problemsOf(key, list, await findStored()) });
  }
};
