import { error, fail } from '@sveltejs/kit';
import { readCheckbox } from '#lib/form-text.ts';
import { requireHost } from '#lib/server/access.ts';
import { readForm } from '#lib/server/body.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { hasResponses, removeExpected } from '#lib/server/db/expected.ts';
import { readListWithLinks } from '#lib/server/db/guest-links.ts';
import { idFrom, readText, requireRight, resultOf } from '#lib/server/expected-page.ts';
import { stateOfPeople } from '#lib/server/expected-state.ts';
import { finish } from '#lib/server/host-page.ts';
import { isUuid } from '#lib/uuid.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** The address names a household, or one person. The page and its form both take it from there. */
const targetOf = (event: RequestEvent) =>
  event.url.searchParams.has('person')
    ? { person: idFrom(event, 'person') }
    : { household: idFrom(event) };

/** Only asks. Nothing is deleted before the host sends the form. */
export const load: PageServerLoad = async (event) => {
  const { hosted } = await requireHost(event, event.params.public_id);
  const target = targetOf(event);
  const { households, links } = await readListWithLinks(getDatabase(), hosted.id);
  const found = households.find(({ id, people }) =>
    'person' in target ? people.some((it) => it.id === target.person) : id === target.household
  );
  if (!found) finish(event, 'gone', 'expected');
  const isWhole = !('person' in target) || found.people.length === 1;
  return {
    /** Responses lose their household then. */
    hasResponses: isWhole && (await hasResponses(getDatabase(), hosted.id, found.id)),
    /** They end with the household. When only one person goes, the host decides. */
    links: links.has(found.id) ? (isWhole ? ('end' as const) : ('stay' as const)) : undefined,
    people: found.people,
    person: 'person' in target ? found.people.find(({ id }) => id === target.person) : undefined,
    state: stateOfPeople(found.people),
    /** Part of the form, because the address of a person does not say where they were. */
    household: found.id
  };
};

export const actions: Actions = {
  /** Deletes at once, in every state of the event. A second form does no harm. */
  default: async (event) => {
    const form = await readForm(event.request);
    const right = await requireRight(event);
    const state = readText(form, 'state');
    const ends = readCheckbox(form, 'revoke') === true;
    const from = readText(form, 'household');
    const target = targetOf(event);
    // Otherwise nobody could say whose links to revoke once the person has left.
    if (ends && 'person' in target && !isUuid(from)) error(400);
    const result = resultOf(
      event,
      await removeExpected(
        ...([getDatabase(), right] as const),
        'person' in target ? { ...target, from } : target,
        state,
        ends
      )
    );
    if (result === 'ended') finish(event, 'links_ended', 'expected');
    if (result === 'elsewhere') finish(event, 'links_ended_elsewhere', 'expected');
    if (result === 'removed' || result === 'gone') finish(event, result, 'expected');
    if (result === 'closed') error(404);
    // The page shows what is stored now, and its form is about that.
    return fail(409, { outdated: true, revokes: ends ? from : undefined });
  }
};
