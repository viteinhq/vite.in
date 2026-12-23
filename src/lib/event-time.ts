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
