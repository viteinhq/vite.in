import { formatEventDate, formatEventTime } from '#lib/event-time.ts';
import type { Event } from './db/events.ts';

type Details = Pick<
  Event,
  'title' | 'startsAt' | 'endsAt' | 'timezone' | 'locationName' | 'deleteAfter'
>;

/**
 * Prepares what every page about an event shows. The server formats the dates, so that they never
 * change when the scripts arrive in a browser that writes them in another way.
 */
export function eventFacts(event: Details, locale: string) {
  const { title, startsAt, endsAt, timezone, locationName, deleteAfter } = event;
  const at = (instant: Date) => ({
    date: formatEventDate(instant, timezone, locale),
    time: formatEventTime(instant, timezone, locale)
  });
  return {
    title,
    start: at(startsAt),
    end: endsAt && at(endsAt),
    timeZone: timezone,
    location: locationName,
    /** The day until which the data is kept. */
    keptUntil: at(deleteAfter).date
  };
}
export type EventFacts = ReturnType<typeof eventFacts>;
