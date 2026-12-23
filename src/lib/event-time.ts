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
