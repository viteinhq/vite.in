import {
  MAX_ADDRESS,
  MAX_DESCRIPTION,
  MAX_LOCATION,
  MAX_TITLE,
  readEventValues,
  SILENCE_MEANS,
  type EventProblems,
  type EventValues
} from '#lib/event.ts';
import { isDate, isTimeZone, toInstant, toLocal } from '#lib/event-time.ts';
import { characters, isReadable, isVisible } from '#lib/form-text.ts';
import { highlightProblem } from '#lib/highlight.ts';
import { matchLocale } from '#lib/locale.ts';
import { isLocale } from '#lib/paraglide/runtime.js';
import { MAX_COMPANIONS, MAX_NAME, parseCount } from '#lib/response.ts';
import { designOf, isTheme, parseVariant } from '#lib/ui/themes.ts';
import type { Event } from './db/events.ts';

const MAX_YEARS_AHEAD = 2;
/** The database measures the same: 30 times 24 hours. */
const MAX_DURATION = 30 * 24 * 60 * 60 * 1000;

/** Everything about an event that its host can enter and change. */
export type EventInput = Pick<
  Event,
  | 'title'
  | 'hostName'
  | 'description'
  | 'locale'
  | 'startsAt'
  | 'endsAt'
  | 'timezone'
  | 'locationName'
  | 'address'
  | 'maxCompanions'
> &
  /** Undefined when the form does not have the field. What is stored stays as it is then. */
  Partial<
    Pick<Event, 'theme' | 'themeVariant' | 'highlight' | 'rsvpDate' | 'silenceMeans' | 'allowMaybe'>
  >;

interface Result {
  /** Missing when there are problems. */
  input?: EventInput;
  values: EventValues;
  problems: EventProblems;
  /** What the corrected form contains, see `movingDeadline`. */
  movingDeadline: string;
}

/** Until when an event can start. */
function latestStart(now: Date): Date {
  const latest = new Date(now);
  latest.setUTCFullYear(latest.getUTCFullYear() + MAX_YEARS_AHEAD);
  return latest;
}

/** What is wrong with a start. `now` comes from the clock of Postgres. */
function problemOfStart(start: ReturnType<typeof toInstant>, now: Date): EventProblems['start'] {
  if (!start) return 'missing';
  if (start === 'skipped') return 'skipped';
  if (start <= now) return 'past';
  return start > latestStart(now) ? 'late' : undefined;
}

/** Reads only the start, for an event whose time zone is known. The same rules as below. */
export function readStart(
  { startDate, startTime }: Pick<EventValues, 'startDate' | 'startTime'>,
  timeZone: string,
  now: Date
): Date | NonNullable<EventProblems['start']> {
  const start = toInstant(startDate, startTime, timeZone);
  const problem = problemOfStart(start, now);
  // Only for the types: a start without a problem is a date.
  return problem ?? (start instanceof Date ? start : 'missing');
}

/**
 * Reads the fields of a new or changed event. Never throws, whatever the form contains. `now`
 * comes from the clock of Postgres. `stored` is the event as it is now. Its deadline may have passed,
 * because the host can still change everything else. When the form names a deadline, it alone decides
 * whether that moves with the start, see `movingDeadline`, and not what is stored. So such a form always
 * means the same, also when it arrives once more after the change that it has made. Without the field,
 * `updateEvent` decides with the deadline that is stored.
 */
export function readEvent(form: FormData, now: Date, stored?: Pick<Event, 'rsvpDate'>): Result {
  const values = readEventValues(form);
  const { title, hostName, startDate, startTime, endDate, endTime } = values;
  const { timeZone, location, address, description, locale } = values;
  const maxCompanions = parseCount(values.maxCompanions);
  const { theme, highlight = '' } = values;
  const themeVariant = parseVariant(values.themeVariant ?? '');

  const problems: EventProblems = {};
  if (!isReadable(title, MAX_TITLE)) problems.title = true;
  if (!isReadable(hostName, MAX_NAME)) problems.hostName = true;
  if (characters(location) > MAX_LOCATION) problems.location = true;
  if (characters(address) > MAX_ADDRESS) problems.address = true;
  if (characters(description) > MAX_DESCRIPTION) problems.description = true;
  if (!isLocale(locale)) problems.locale = true;
  if (maxCompanions === null || maxCompanions > MAX_COMPANIONS) problems.maxCompanions = true;
  if (theme !== undefined && !isTheme(theme)) problems.theme = true;
  if (values.themeVariant !== undefined && !themeVariant) problems.themeVariant = true;
  const tooMuch = highlightProblem(highlight);
  if (tooMuch) problems.highlight = tooMuch;

  const knowsZone = isTimeZone(timeZone);
  if (!knowsZone) problems.timeZone = true;
  // Without a time zone, only missing dates can be found.
  const zone = knowsZone ? timeZone : 'UTC';
  const start = toInstant(startDate, startTime, zone);
  const startProblem = problemOfStart(start, now);
  if (startProblem && (knowsZone || startProblem === 'missing')) problems.start = startProblem;

  const end = endDate || endTime ? toInstant(endDate, endTime, zone) : null;
  if (end === undefined) problems.end = 'incomplete';
  else if (knowsZone && end === 'skipped') problems.end = 'skipped';
  else if (knowsZone && end instanceof Date && start instanceof Date) {
    if (end < start) problems.end = 'early';
    else if (end.getTime() - start.getTime() > MAX_DURATION) problems.end = 'late';
  }

  // Both stay as they are when the form does not have them.
  const { rsvpDate: chosen } = values;
  // Once the host has chosen another day, that one stands for itself, also in the corrected form.
  const moves = !!chosen && chosen === readMovingDeadline(form);
  const rsvpDate = moves && start instanceof Date ? toLocal(start, zone).date : chosen;
  if (rsvpDate) {
    if (!isDate(rsvpDate)) problems.rsvpDate = 'invalid';
    else if (knowsZone && rsvpDate !== stored?.rsvpDate && rsvpDate < toLocal(now, zone).date) {
      problems.rsvpDate = 'past';
    } else if (knowsZone && start instanceof Date && rsvpDate > toLocal(start, zone).date) {
      problems.rsvpDate = 'late';
    }
  }
  const silenceMeans = SILENCE_MEANS.find((meaning) => meaning === values.silenceMeans);
  if (values.silenceMeans !== undefined && !silenceMeans) problems.silenceMeans = 'unknown';
  else if (silenceMeans === 'no' && rsvpDate === '') problems.silenceMeans = 'alone';

  if (
    maxCompanions === null ||
    !(start instanceof Date) ||
    end === 'skipped' ||
    Object.keys(problems).length > 0
  ) {
    // Contains the day that has arrived, like the values.
    return { values, problems, movingDeadline: moves ? chosen : '' };
  }
  const input = {
    title,
    hostName,
    description: description || null,
    locale,
    startsAt: start,
    endsAt: end ?? null,
    timezone: timeZone,
    locationName: location || null,
    address: address || null,
    maxCompanions,
    theme,
    themeVariant,
    highlight: values.highlight === undefined ? undefined : isVisible(highlight) ? highlight : null,
    rsvpDate: rsvpDate === '' ? null : rsvpDate,
    silenceMeans,
    allowMaybe: values.allowMaybe
  };
  return { input, values, problems, movingDeadline: (moves && rsvpDate) || '' };
}

/**
 * The deadline that a form for these values contains, if it is on the day of the start, and otherwise
 * nothing. The form names it in a hidden field. When the deadline that arrives is still this one, it
 * moves with the start. Any other one is a choice of the host.
 */
export const movingDeadline = ({
  rsvpDate,
  startDate
}: Pick<EventValues, 'rsvpDate' | 'startDate'>): string =>
  rsvpDate && rsvpDate === startDate ? rsvpDate : '';

/** One that is missing or invalid says that the deadline does not move by itself. */
function readMovingDeadline(form: FormData): string {
  const value = form.get('moving_deadline');
  return typeof value === 'string' && isDate(value) ? value : '';
}

/** What the form shows for an event that exists. */
export function eventValues(event: EventInput): EventValues {
  const { title, hostName, timezone, startsAt, endsAt, maxCompanions } = event;
  const design = designOf(event.theme ?? '', event.themeVariant ?? 1);
  const start = toLocal(startsAt, timezone);
  const end = endsAt && toLocal(endsAt, timezone);
  return {
    title,
    hostName,
    startDate: start.date,
    startTime: start.time,
    endDate: end?.date ?? '',
    endTime: end?.time ?? '',
    timeZone: timezone,
    location: event.locationName ?? '',
    address: event.address ?? '',
    description: event.description ?? '',
    // A language without translation is no choice, so the host has to make one.
    locale: matchLocale(event.locale) ?? '',
    maxCompanions: String(maxCompanions),
    theme: design.theme,
    themeVariant: String(design.variant),
    highlight: event.highlight ?? '',
    rsvpDate: event.rsvpDate ?? '',
    silenceMeans: event.silenceMeans ?? 'open',
    allowMaybe: event.allowMaybe ?? true
  };
}

/** The time zones of the form. Includes `chosen`, because some have several names. */
export function timeZones(chosen?: string): string[] {
  const zones = new Set([...Intl.supportedValuesOf('timeZone'), 'UTC']);
  if (chosen && isTimeZone(chosen)) zones.add(chosen);
  return [...zones].sort();
}
