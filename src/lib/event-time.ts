// Shows an instant as clock and calendar at the place of the event do, wherever the reader is.
// Numbers inside of texts are formatted by the texts themselves, see `guest_count`.

/** Such as `18:00`. */
export function formatEventTime(instant: Date, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone }).format(instant);
}

/** Such as `Samstag, 27. März 2027`. */
export function formatEventDate(instant: Date, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone }).format(instant);
}

/** Such as `12. Juni 2027, 18:05`, for the moment when something has happened. */
export function formatMoment(instant: Date, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone
  }).format(instant);
}

/** Such as `27`. */
export function formatEventDay(instant: Date, timeZone: string, locale: string): string {
  const parts = new Intl.DateTimeFormat(locale, { day: 'numeric', timeZone }).formatToParts(
    instant
  );
  return parts.find(({ type }) => type === 'day')?.value ?? '';
}

/** A piece of a date, so that a design can give the day a place of its own. */
export interface DatePart {
  part: 'weekday' | 'comma' | 'day' | 'point' | 'month';
  text: string;
}

/**
 * The same text as `formatEventDate` in pieces: the weekday, the day, the month with its year, and
 * what separates them. Undefined for a language that writes a date in another order.
 */
export function eventDateParts(
  instant: Date,
  timeZone: string,
  locale: string
): DatePart[] | undefined {
  const parts = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone }).formatToParts(
    instant
  );
  const day = parts.findIndex(({ type }) => type === 'day');
  const month = parts.findIndex(({ type }) => type === 'month');
  if (parts[0]?.type !== 'weekday' || day < 1 || month < day) return undefined;
  const text = (from: number, to?: number) =>
    parts
      .slice(from, to)
      .map(({ value }) => value)
      .join('');
  return [
    { part: 'weekday', text: text(0, 1) },
    { part: 'comma', text: text(1, day) },
    { part: 'day', text: text(day, day + 1) },
    { part: 'point', text: text(day + 1, month) },
    { part: 'month', text: text(month) }
  ];
}

/** True for IANA names such as `Europe/Zurich`. An offset such as `+01:00` knows no summer time. */
export function isTimeZone(value: string): boolean {
  if (!/^[a-z]/i.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** What a clock at this place shows, as if it were UTC. */
export function wallClock(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric'
  }).formatToParts(instant);
  const part = (type: string) => Number(parts.find((it) => it.type === type)?.value);
  return Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second')
  );
}

/** What date and time fields show for an instant, the opposite of `toInstant`. */
export function toLocal(instant: Date, timeZone: string): { date: string; time: string } {
  const [date = '', time = ''] = new Date(wallClock(instant.getTime(), timeZone))
    .toISOString()
    .split('T');
  return { date, time: time.slice(0, 5) };
}

const DAY = 24 * 60 * 60 * 1000;

/** True for a day of the calendar such as `2027-06-12`. */
export function isDate(value: string): boolean {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const date = Date.parse(`${value}T00:00:00Z`);
  // JavaScript turns 30 February into a day in March.
  return !Number.isNaN(date) && new Date(date).toISOString().startsWith(value);
}

/**
 * Finds the instant of a local date such as `2027-06-12` and a local time such as `18:00`. When
 * the clocks go back, some times exist twice, and this is the first one. When they go forward,
 * some do not exist at all, and the result is `skipped`. Undefined for anything that is no date
 * or no time.
 */
export function toInstant(
  date: string,
  time: string,
  timeZone: string
): Date | 'skipped' | undefined {
  if (!isDate(date) || !/^\d\d:\d\d$/.test(time)) return undefined;
  const text = `${date}T${time}:00.000Z`;
  const local = Date.parse(text);
  // JavaScript turns 24:00 into the next day.
  if (Number.isNaN(local) || new Date(local).toISOString() !== text) return undefined;
  // The clocks change at most once within these two days, so one of the two offsets applies.
  const instants = [local - DAY, local + DAY]
    .map((nearby) => local - (wallClock(nearby, timeZone) - nearby))
    .filter((instant) => wallClock(instant, timeZone) === local);
  return instants.length > 0 ? new Date(Math.min(...instants)) : 'skipped';
}
