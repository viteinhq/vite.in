import { isDate, toInstant, toLocal, wallClock } from './event-time.ts';

// The host chooses a day. It ends when the next one begins at the place of the event.

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/** The first moment of a day such as `2027-06-05`. */
function startOfDay(date: string, timeZone: string): Date {
  const midnight = toInstant(date, '00:00', timeZone);
  if (midnight instanceof Date) return midnight;
  // At some places, the clocks go forward over midnight. Finds the minute when they do.
  const target = Date.parse(`${date}T00:00:00Z`);
  let [before, after] = [target - DAY, target + DAY];
  while (after - before > MINUTE) {
    const middle = Math.floor((before + after) / 2 / MINUTE) * MINUTE;
    if (wallClock(middle, timeZone) < target) before = middle;
    else after = middle;
  }
  return new Date(after);
}

/**
 * Until when a response is in time: the end of the chosen day, or the start of the event if that
 * comes first. The deadline itself is already late.
 */
export function deadlineOf(date: string, startsAt: Date, timeZone: string): Date {
  if (!isDate(date)) throw new Error('The deadline is not a date');
  const next = new Date(Date.parse(`${date}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
  if (date >= toLocal(startsAt, timeZone).date) return startsAt;
  return new Date(Math.min(startOfDay(next, timeZone).getTime(), startsAt.getTime()));
}

interface Start {
  startsAt: Date;
  timezone: string;
}

/** A deadline on the day of the start moves with it. An earlier one keeps its date. */
export function followStart(date: string, before: Start, after: Start): string {
  const dayOf = ({ startsAt, timezone }: Start) => toLocal(startsAt, timezone).date;
  return date === dayOf(before) ? dayOf(after) : date;
}

/**
 * The same form can arrive once more after it has moved the start and the deadline with it. It still
 * contains the day from before. Returns the stored day then, and otherwise the one of the form.
 */
export function alreadyFollowed(
  date: string,
  stored: Start & {
    rsvpDate: string | null;
    previousDetails: { startsAt: string; timezone: string } | null;
  }
): string {
  const { previousDetails: previous, rsvpDate } = stored;
  if (!previous || !rsvpDate) return date;
  const before = { startsAt: new Date(previous.startsAt), timezone: previous.timezone };
  return followStart(date, before, stored) === rsvpDate ? rsvpDate : date;
}

/** Such as `5. Juni`. The year follows unless it is the one of the event. */
export function formatDay(date: string, locale: string, yearOfEvent?: string): string {
  const year = yearOfEvent === undefined || date.startsWith(yearOfEvent) ? undefined : 'numeric';
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    year,
    timeZone: 'UTC'
  }).format(new Date(`${date}T12:00:00Z`));
}
