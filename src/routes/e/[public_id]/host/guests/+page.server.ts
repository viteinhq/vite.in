import { may } from '#lib/event-rules.ts';
import { formatMoment } from '#lib/event-time.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { viewOf } from '#lib/server/assignment-page.ts';
import { readGuestsWithList } from '#lib/server/db/assignments.ts';
import { countQuestions } from '#lib/server/db/questions.ts';
import {
  deadlineOfHost,
  pageNumber,
  partOfList,
  requirePublished,
  statusFilter,
  takeDone
} from '#lib/server/host-page.ts';
import type { PageServerLoad } from './$types';

/** Nothing here needs scripts, and without them the page does not contain everything twice. */
export const csr = false;

/** How many households with several responses the page names. */
const MAX_NAMED = 10;

/** All responses of an event, for its host. */
export const load: PageServerLoad = async (event) => {
  const { hosted, right } = await requirePublished(event);
  const { locale } = event.locals;
  const status = statusFilter(event);
  const { guests, list, repeated, ...numbers } = await readGuestsWithList(
    ...([getDatabase(), hosted.id, { status, page: pageNumber(event) }] as const)
  );
  const { open, paused, timezone } = hosted;
  return {
    ...{ ...numbers, status, open, paused },
    cancelled: hosted.phase === 'cancelled',
    canEnter: may('enter', hosted.phase),
    canConfirm: may('vouch', hosted.phase),
    deadline: deadlineOfHost(hosted, locale),
    questions: await countQuestions(getDatabase(), hosted.id),
    /** How many responses a click can assign. */
    certain: [...list.suggestions.values()].filter(({ level }) => level === 'certain').length,
    repeated: {
      households: repeated.slice(0, MAX_NAMED).map(({ id, people }) => ({ id, people })),
      more: Math.max(0, repeated.length - MAX_NAMED)
    },
    /** Where the forms of this page lead back to. */
    place: partOfList(event).replace('?', '&'),
    guests: guests.map(({ decidedAt, householdId, notOnList, isPersonal, ...guest }) => ({
      ...guest,
      // Without a list of expected guests, the page says nothing about it.
      assignment: viewOf({ id: guest.id, householdId, notOnList, isPersonal }, list),
      at: formatMoment(decidedAt, timezone, locale)
    })),
    invitation: `${event.url.origin}/e/${right.publicId}`,
    done: takeDone(event)
  };
};
