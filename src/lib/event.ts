/** The same limits as in the database. */
export const MAX_TITLE = 120;
export const MAX_LOCATION = 80;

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
  /** Null when the field did not contain a whole number. */
  maxCompanions: number | null;
}

/** The fields that need a correction, for dates with the reason. */
export interface EventProblems {
  title?: true;
  hostName?: true;
  start?: 'missing' | 'skipped' | 'past' | 'late';
  end?: 'incomplete' | 'skipped' | 'early' | 'late';
  timeZone?: true;
  location?: true;
  maxCompanions?: true;
}
