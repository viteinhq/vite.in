import { MAX_LOCATION, MAX_TITLE, type EventProblems, type EventValues } from '#lib/event.ts';
import { isTimeZone, toInstant } from '#lib/event-time.ts';
import { MAX_COMPANIONS, MAX_NAME, parseCount } from '#lib/response.ts';
import type { NewEvent } from './db/events.ts';
import { characters, cut, isReadable, readLine, readNumberText } from './form-text.ts';

const MAX_YEARS_AHEAD = 2;
/** The database measures the same: 30 times 24 hours. */
const MAX_DURATION = 30 * 24 * 60 * 60 * 1000;
/** The longest value of the other fields. Names of time zones have 32 characters at most. */
const MAX_SHORT = 64;

type Input = Pick<
  NewEvent,
  'title' | 'hostName' | 'startsAt' | 'endsAt' | 'timezone' | 'locationName' | 'maxCompanions'
>;
interface Result {
  /** Missing when there are problems. */
  input?: Input;
  values: EventValues;
  problems: EventProblems;
}

/**
 * Reads the fields of a new event. Never throws, whatever the form contains. `now` comes from the
 * clock of Postgres.
 */
export function readEvent(form: FormData, now: Date): Result {
  // Twice the maximum is enough to shorten a text that is a little too long.
  const short = (name: string, length = MAX_SHORT) => cut(readLine(form, name), length);
  const values: EventValues = {
    title: short('title', 2 * MAX_TITLE),
    hostName: short('host_name', 2 * MAX_NAME),
    startDate: short('start_date'),
    startTime: short('start_time'),
    endDate: short('end_date'),
    endTime: short('end_time'),
    timeZone: short('time_zone'),
    location: short('location', 2 * MAX_LOCATION),
    maxCompanions: readNumberText(form, 'max_companions')
  };
  const { title, hostName, startDate, startTime, endDate, endTime } = values;
  const { timeZone, location } = values;
  const maxCompanions = parseCount(values.maxCompanions);

  const problems: EventProblems = {};
  if (!isReadable(title, MAX_TITLE)) problems.title = true;
  if (!isReadable(hostName, MAX_NAME)) problems.hostName = true;
  if (characters(location) > MAX_LOCATION) problems.location = true;
  if (maxCompanions === null || maxCompanions > MAX_COMPANIONS) problems.maxCompanions = true;

  const knowsZone = isTimeZone(timeZone);
  if (!knowsZone) problems.timeZone = true;
  // Without a time zone, only missing dates can be found.
  const zone = knowsZone ? timeZone : 'UTC';
  const latest = new Date(now);
  latest.setUTCFullYear(latest.getUTCFullYear() + MAX_YEARS_AHEAD);
  const start = toInstant(startDate, startTime, zone);
  if (!start) problems.start = 'missing';
  else if (knowsZone && start === 'skipped') problems.start = 'skipped';
  else if (knowsZone && start <= now) problems.start = 'past';
  else if (knowsZone && start > latest) problems.start = 'late';

  const end = endDate || endTime ? toInstant(endDate, endTime, zone) : null;
  if (end === undefined) problems.end = 'incomplete';
  else if (knowsZone && end === 'skipped') problems.end = 'skipped';
  else if (knowsZone && end instanceof Date && start instanceof Date) {
    if (end < start) problems.end = 'early';
    else if (end.getTime() - start.getTime() > MAX_DURATION) problems.end = 'late';
  }

  if (
    maxCompanions === null ||
    !(start instanceof Date) ||
    end === 'skipped' ||
    Object.keys(problems).length > 0
  ) {
    return { values, problems };
  }
  const input = {
    title,
    hostName,
    startsAt: start,
    endsAt: end,
    timezone: timeZone,
    locationName: location || null,
    maxCompanions
  };
  return { input, values, problems };
}

/** The time zones of the form. Includes `chosen`, because some have several names. */
export function timeZones(chosen?: string): string[] {
  const zones = new Set([...Intl.supportedValuesOf('timeZone'), 'UTC']);
  if (chosen && isTimeZone(chosen)) zones.add(chosen);
  return [...zones].sort();
}
