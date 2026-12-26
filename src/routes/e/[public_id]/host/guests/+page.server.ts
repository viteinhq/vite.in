import { may } from '#lib/event-rules.ts';
import { formatMoment } from '#lib/event-time.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readGuests } from '#lib/server/db/guests.ts';
import { countQuestions } from '#lib/server/db/questions.ts';
import { deadlineOfHost, pageNumber, requirePublished, takeDone } from '#lib/server/host-page.ts';
import { RESPONSE_STATUS } from '#lib/response-rules.ts';
import type { PageServerLoad } from './$types';

/** Nothing here needs scripts, and without them the page does not contain everything twice. */
export const csr = false;

/** All responses of an event, for its host. */
export const load: PageServerLoad = async (event) => {
  const { hosted, right } = await requirePublished(event);
  const { locale } = event.locals;
  const asked = event.url.searchParams.get('status');
  // An unknown status shows everything.
  const status = RESPONSE_STATUS.find((it) => it === asked);
  const { guests, ...numbers } = await readGuests(getDatabase(), hosted.id, {
    ...{ status, page: pageNumber(event) }
  });
  const { open, paused, timezone } = hosted;
  return {
    ...{ ...numbers, status, open, paused },
    cancelled: hosted.phase === 'cancelled',
    canEnter: may('enter', hosted.phase),
    canConfirm: may('vouch', hosted.phase),
    deadline: deadlineOfHost(hosted, locale),
    questions: await countQuestions(getDatabase(), hosted.id),
    guests: guests.map(({ decidedAt, ...guest }) => ({
      ...guest,
      at: formatMoment(decidedAt, timezone, locale)
    })),
    invitation: `${event.url.origin}/e/${right.publicId}`,
    done: takeDone(event)
  };
};
