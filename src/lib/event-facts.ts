import { formatDay } from './deadline.ts';
import { DEFAULT_TIME_ZONE, publicUntil, type EventValues } from './event.ts';
import {
  eventDateParts,
  formatEventDate,
  formatEventDay,
  formatEventTime,
  isDate,
  isTimeZone,
  toInstant,
  toLocal,
  type DatePart
} from './event-time.ts';
import { initialOf, shownHighlight } from './highlight.ts';
import { matchLocale } from './locale.ts';
import { m } from './paraglide/messages.js';
import type { Locale } from './paraglide/runtime.js';
import { parseCount } from './response.ts';

/** What a page about an event tells its readers, as finished text. */
export interface EventFacts {
  title: string;
  hostName: string;
  /** Date and time, one line each. */
  when: string[];
  /** The first line of `when` in pieces, if it is nothing but a date. */
  date?: DatePart[];
  timeZone: string;
  location: string | null;
  address: string | null;
  description: string | null;
  /** What the host wants to stand out. */
  highlight: string | null;
  /** The day of the start, which can stand out instead. Missing while it is not known. */
  day?: string;
  /** The first letter of the host, which can stand out instead. */
  initial: string;
  /** What a guest has to know before responding, one sentence each. */
  reply: string[];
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
  highlight: string | null;
  rsvpDate: string | null;
  silenceMeans: string;
  /** The deadline has passed. */
  late: boolean;
  maxCompanions: number;
  deleteAfter: Date;
}

/** Such as `Bitte antworte bis 5. Juni.` and `Ohne Antwort rechnen wir nicht mit dir.` */
function replyNotes(
  {
    rsvpDate,
    silenceMeans,
    late,
    maxCompanions
  }: Pick<Details, 'rsvpDate' | 'silenceMeans' | 'late' | 'maxCompanions'>,
  yearOfEvent: string | undefined,
  locale: Locale
): string[] {
  const date = rsvpDate && formatDay(rsvpDate, locale, yearOfEvent);
  const notes: string[] = [];
  if (date && late) notes.push(m.invitation_deadline_passed({ date }, { locale }));
  else if (date) {
    notes.push(m.invitation_deadline({ date }, { locale }));
    if (silenceMeans === 'no') notes.push(m.invitation_silence({}, { locale }));
  }
  if (maxCompanions === 0) notes.push(m.invitation_alone({}, { locale }));
  return notes;
}

/** Such as `Samstag, 12. Juni 2027` and `18:00 bis 23:00 Uhr`. */
export function eventDates(
  startsAt: Date,
  endsAt: Date | null,
  timeZone: string,
  locale: Locale
): Pick<EventFacts, 'when' | 'date' | 'day'> {
  const at = (instant: Date) => ({
    date: formatEventDate(instant, timeZone, locale),
    time: formatEventTime(instant, timeZone, locale)
  });
  const start = at(startsAt);
  const end = endsAt && at(endsAt);
  const day = formatEventDay(startsAt, timeZone, locale);
  if (end && start.date !== end.date) {
    return { when: [m.event_start(start, { locale }), m.event_end(end, { locale })], day };
  }
  const time = end
    ? m.event_times({ start: start.time, end: end.time }, { locale })
    : m.event_time(start, { locale });
  return { when: [start.date, time], date: eventDateParts(startsAt, timeZone, locale), day };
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
    ...eventDates(startsAt, endsAt, timezone, locale),
    timeZone: timezone,
    location: event.locationName,
    address,
    description,
    highlight: shownHighlight(event.highlight),
    initial: initialOf(hostName, locale),
    reply: replyNotes(event, toLocal(startsAt, timezone).date.slice(0, 4), locale),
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
  const hostName = values.hostName || m.live_host({}, { locale });
  // What the server will not accept is not part of the invitation either.
  const { rsvpDate = '', silenceMeans = 'open' } = values;
  const start = startsAt && toLocal(startsAt, timeZone).date;
  const isValid = isDate(rsvpDate) && (start === null || rsvpDate <= start);
  const deadline = {
    rsvpDate: isValid ? rsvpDate : null,
    silenceMeans,
    late: false,
    maxCompanions: parseCount(values.maxCompanions) ?? 1
  };
  const facts: EventFacts = {
    title: values.title || m.live_title({}, { locale }),
    hostName,
    ...(startsAt
      ? eventDates(startsAt, endsAt, timeZone, locale)
      : { when: [m.live_when({}, { locale })] }),
    timeZone,
    location: values.location || null,
    address: values.address || null,
    description: values.description || null,
    highlight: shownHighlight(values.highlight),
    initial: initialOf(hostName, locale),
    reply: replyNotes(deadline, start?.slice(0, 4), locale),
    keptUntil:
      startsAt === null
        ? undefined
        : formatEventDate(publicUntil({ startsAt, endsAt }, retentionDays), timeZone, locale)
  };
  return { facts, locale };
}
