import { eventFacts } from '#lib/event-facts.ts';
import { DEFAULT_TIME_ZONE } from '#lib/event.ts';
import { toInstant, toLocal } from '#lib/event-time.ts';
import { m } from '#lib/paraglide/messages.js';
import type { PageServerLoad } from './$types';

const DAY = 24 * 60 * 60 * 1000;

/** The first Saturday in four weeks or later, so that the example never looks old. */
function exampleStart(): Date {
  const day = new Date(Date.now() + 28 * DAY);
  day.setUTCDate(day.getUTCDate() + ((6 - day.getUTCDay() + 7) % 7));
  const start = toInstant(toLocal(day, 'UTC').date, '18:00', DEFAULT_TIME_ZONE);
  return start instanceof Date ? start : day;
}

/** Only an example. The server formats its date for the same reason as in a real invitation. */
export const load: PageServerLoad = ({ locals }) => {
  const startsAt = exampleStart();
  return {
    example: eventFacts(
      {
        title: m.home_example_title(),
        hostName: m.home_example_host(),
        description: m.home_example_text(),
        locationName: m.home_example_place(),
        address: null,
        highlight: null,
        startsAt,
        endsAt: null,
        timezone: DEFAULT_TIME_ZONE,
        ...{ rsvpDate: null, silenceMeans: 'open', late: false, maxCompanions: 3 },
        deleteAfter: startsAt
      },
      locals.locale
    )
  };
};
