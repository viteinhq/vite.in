/** Shows an instant as the clock at the place of the event does, wherever the reader is. */
export function formatEventTime(instant: Date, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone }).format(instant);
}
