import { DEFAULT_TIME_ZONE, publicUntil, type EventValues } from './event.ts';
import { formatEventDate, formatEventTime, isTimeZone, toInstant } from './event-time.ts';
import { matchLocale } from './locale.ts';
import { m } from './paraglide/messages.js';
import type { Locale } from './paraglide/runtime.js';

/** What a page about an event tells its readers, as finished text. */
export interface EventFacts {
  title: string;
  hostName: string;
  /** Date and time, one line each. */
  when: string[];
  timeZone: string;
  location: string | null;
  address: string | null;
  description: string | null;
  /** The day until which the data is kept. Missing while the date of the event is not known. */
  keptUntil?: string;
}

interface Details {
  title: string;
  hostName: string;
  startsAt: Date;
  endsAt: Date | null;
  timezone: string;
  locationName: string | null;
  address: string | null;
  description: string | null;
  deleteAfter: Date;
}

/** Such as `Samstag, 12. Juni 2027` and `18:00 bis 23:00 Uhr`. */
function lines(startsAt: Date, endsAt: Date | null, timeZone: string, locale: Locale): string[] {
  const at = (instant: Date) => ({
    date: formatEventDate(instant, timeZone, locale),
    time: formatEventTime(instant, timeZone, locale)
  });
  const start = at(startsAt);
  const end = endsAt && at(endsAt);
  if (!end) return [start.date, m.event_time(start, { locale })];
  return start.date === end.date
    ? [start.date, m.event_times({ start: start.time, end: end.time }, { locale })]
    : [m.event_start(start, { locale }), m.event_end(end, { locale })];
}

/**
 * Prepares what every page about an event shows. The server formats the dates, so that they never
 * change when the scripts arrive in a browser that writes them in another way.
 */
export function eventFacts(event: Details, locale: Locale): EventFacts {
  const { title, hostName, startsAt, endsAt, timezone, address, description } = event;
  return {
    title,
    hostName,
    when: lines(startsAt, endsAt, timezone, locale),
    timeZone: timezone,
    location: event.locationName,
    address,
    description,
    keptUntil: formatEventDate(event.deleteAfter, timezone, locale)
  };
}

/**
 * The same for a form that somebody is still filling in, only for the live preview. Placeholders
 * stand for what every invitation needs. Nothing here asks the server.
 */
export function liveFacts(
  values: EventValues,
  retentionDays: number,
  fallback: Locale
): { facts: EventFacts; locale: Locale } {
  const locale = matchLocale(values.locale) ?? fallback;
  const timeZone = isTimeZone(values.timeZone) ? values.timeZone : DEFAULT_TIME_ZONE;
  const at = (date: string, time: string) => {
    const instant = toInstant(date, time, timeZone);
    return instant instanceof Date ? instant : null;
  };
  const startsAt = at(values.startDate, values.startTime);
  const end = at(values.endDate, values.endTime);
  const endsAt = startsAt && end && end >= startsAt ? end : null;
  const facts: EventFacts = {
    title: values.title || m.live_title({}, { locale }),
    hostName: values.hostName || m.live_host({}, { locale }),
    when: startsAt ? lines(startsAt, endsAt, timeZone, locale) : [m.live_when({}, { locale })],
    timeZone,
    location: values.location || null,
    address: values.address || null,
    description: values.description || null,
    keptUntil:
      startsAt === null
        ? undefined
        : formatEventDate(publicUntil({ startsAt, endsAt }, retentionDays), timeZone, locale)
  };
  return { facts, locale };
}
