import { cut, readCheckbox, readLine, readLines, readNumberText } from './form-text.ts';
import { cleanHighlight, MAX_HIGHLIGHT_LENGTH } from './highlight.ts';
import { MAX_NAME } from './response.ts';

/** The same limits as in the database. */
export const MAX_TITLE = 120;
export const MAX_LOCATION = 80;
export const MAX_ADDRESS = 500;
export const MAX_DESCRIPTION = 4000;
/** What guests read when the event is cancelled. */
export const MAX_CANCEL_MESSAGE = 500;

/** The longest value of the other fields. Names of time zones have 32 characters at most. */
const MAX_SHORT = 64;

/** What the form offers when the browser does not tell the time zone of the host. */
export const DEFAULT_TIME_ZONE = 'Europe/Zurich';

/** What the fields of the form contain, also when it cannot be accepted. */
export interface EventValues {
  title: string;
  hostName: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  timeZone: string;
  location: string;
  address: string;
  description: string;
  /** The language of the invitation. */
  locale: string;
  /** As entered, also when it is not a whole number. */
  maxCompanions: string;
  /** Missing when the form does not have the field, such as one that was opened before an update. */
  theme?: string;
  themeVariant?: string;
  highlight?: string;
  /** Such as `2027-06-05`. Empty without a deadline, missing as above. */
  rsvpDate?: string;
  /** What no response means after the deadline. */
  silenceMeans?: string;
  allowMaybe?: boolean;
}

/** The meanings of silence. The database knows the same. */
export const SILENCE_MEANS = ['open', 'no'] as const;

/** The fields that need a correction, for dates with the reason. */
export interface EventProblems {
  title?: true;
  hostName?: true;
  start?: 'missing' | 'skipped' | 'past' | 'late';
  end?: 'incomplete' | 'skipped' | 'early' | 'late';
  timeZone?: true;
  location?: true;
  address?: true;
  description?: true;
  locale?: true;
  maxCompanions?: true;
  theme?: true;
  themeVariant?: true;
  highlight?: 'long' | 'complex';
  rsvpDate?: 'invalid' | 'past' | 'late';
  /** `alone` without a deadline, which gives it its meaning. */
  silenceMeans?: 'unknown' | 'alone';
}

/**
 * Reads the fields of the form as they were entered, on the server and for the live preview. Never
 * throws, whatever the form contains.
 */
export function readEventValues(form: FormData): EventValues {
  // Twice the maximum is enough to shorten a text that is a little too long.
  const line = (name: string, length = MAX_SHORT) => cut(readLine(form, name), length);
  const lines = (name: string, length: number) => cut(readLines(form, name), length);
  const given = (name: string) => (form.has(name) ? line(name) : undefined);
  return {
    title: line('title', 2 * MAX_TITLE),
    hostName: line('host_name', 2 * MAX_NAME),
    startDate: line('start_date'),
    startTime: line('start_time'),
    endDate: line('end_date'),
    endTime: line('end_time'),
    timeZone: line('time_zone'),
    location: line('location', 2 * MAX_LOCATION),
    address: lines('address', 2 * MAX_ADDRESS),
    description: lines('description', 2 * MAX_DESCRIPTION),
    locale: line('locale'),
    maxCompanions: readNumberText(form, 'max_companions'),
    theme: given('theme'),
    themeVariant: given('theme_variant'),
    // Also turns the rare characters for a new line into a space.
    highlight: form.has('highlight')
      ? cut(cleanHighlight(readLine(form, 'highlight')), 2 * MAX_HIGHLIGHT_LENGTH)
      : undefined,
    rsvpDate: given('rsvp_date'),
    silenceMeans: given('silence_means'),
    allowMaybe: readCheckbox(form, 'allow_maybe')
  };
}

const DAY = 24 * 60 * 60 * 1000;

/** Until when the data of a published event is kept, by the setting of the operator. */
export const publicUntil = (
  { startsAt, endsAt }: { startsAt: Date; endsAt: Date | null },
  retentionDays: number
) => new Date((endsAt ?? startsAt).getTime() + retentionDays * DAY);
