import { error, fail, redirect } from '@sveltejs/kit';
import { readHousehold, valueOf } from '#lib/server/assignment-page.ts';
import { readForm } from '#lib/server/body.ts';
import { assignResponse, NOBODY, readUnassigned } from '#lib/server/db/assignments.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { idFrom, readText } from '#lib/server/expected-page.ts';
import { finish, partOfList, requirePublished } from '#lib/server/host-page.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** Nothing here needs scripts, and without them the page does not contain the whole list twice. */
export const csr = false;

/** How many matching households have a button of their own. The list below has all of them. */
const MAX_SHOWN = 10;

/** Only shows suggestions. Nothing is assigned before the host sends a form. */
export const load: PageServerLoad = async (event) => {
  const { hosted, right } = await requirePublished(event);
  const id = idFrom(event);
  const place = partOfList(event);
  const found = await readUnassigned(getDatabase(), hosted.id, id);
  // Perhaps the guest has deleted it since the list was opened.
  if (!found) finish(event, 'gone', 'guests', place);
  const { guest, decision, suggestion, isPersonal } = found;
  // Without a list of expected guests, there is nothing to decide. After a form, the page says why.
  const isForm = event.request.method === 'POST';
  if (found.households.length === 0 && !decision && !isForm) {
    redirect(303, `/e/${right.publicId}/host/guests${place}`);
  }
  const households = found.households.map(({ id, people, responses }) => ({
    ...{ id, people, hasResponded: responses > 0, value: valueOf({ id, people }) }
  }));
  const matching = suggestion
    ? households.filter((it) => suggestion.households.includes(it.id))
    : [];
  return {
    ...{ id, place, decision, households, isPersonal },
    guest: { ...guest, answers: {} },
    isNobody: decision === NOBODY,
    assigned: households.find((it) => it.id === decision),
    suggestion: suggestion && {
      level: suggestion.level,
      households: matching.slice(0, MAX_SHOWN),
      more: Math.max(0, matching.length - MAX_SHOWN)
    }
  };
};

/** Stores a decision and leads back to the list, or shows what is stored now. */
async function decide(
  event: RequestEvent,
  choose: (form: FormData) => Parameters<typeof assignResponse>[3] | 'missing'
) {
  const form = await readForm(event.request);
  const { right } = await requirePublished(event);
  const id = idFrom(event);
  const to = choose(form);
  const seen = readText(form, 'seen');
  // Keeps what the host has seen, so that the corrected form is still about that.
  if (to === 'missing') return fail(400, { problem: true, seen });
  const result = await assignResponse(getDatabase(), right, id, to, seen);
  if (!result) error(404);
  if (result === 'assigned' || result === 'gone') {
    const done = to === undefined ? 'unassigned' : to === NOBODY ? 'not_listed' : 'assigned';
    finish(event, result === 'gone' ? 'gone' : done, 'guests', partOfList(event));
  }
  return fail(409, { reason: result });
}

export const actions: Actions = {
  /** Assigns the response to a household. */
  assign: (event) => decide(event, (form) => readHousehold(form) ?? 'missing'),
  /** Says that it belongs to nobody on the list. */
  nobody: (event) => decide(event, () => NOBODY),
  /** Takes either back. */
  undo: (event) => decide(event, () => undefined)
};
