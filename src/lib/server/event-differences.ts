import type { EventValues } from '#lib/event.ts';
import { formatEventDate, isDate } from '#lib/event-time.ts';
import { languageName } from '#lib/locale.ts';
import { m } from '#lib/paraglide/messages.js';
import { isLocale, type Locale } from '#lib/paraglide/runtime.js';
import { COLOR_NAMES, THEME_NAMES } from '#lib/ui/design-names.ts';
import { designOf } from '#lib/ui/themes.ts';

/** A detail that a host has entered in another way than somebody else has stored it since. */
export interface EventDifference {
  label: string;
  stored: string;
  entered: string;
}

/**
 * Compares what is stored with what a host has entered, as texts for the page. The server formats the
 * dates, so that they never change when the scripts arrive.
 */
export function eventDifferences(
  stored: EventValues,
  entered: EventValues,
  locale: Locale
): EventDifference[] {
  const day = (date: string) =>
    isDate(date) ? formatEventDate(new Date(`${date}T12:00:00Z`), 'UTC', locale) : date;
  const at = (date: string, time: string) =>
    date && time ? m.event_start({ date: day(date), time }) : `${date} ${time}`.trim();
  const design = (values: EventValues) => {
    const { theme, variant } = designOf(values.theme ?? '', Number(values.themeVariant));
    return `${THEME_NAMES[theme]()}, ${COLOR_NAMES[theme][variant - 1]?.() ?? ''}`;
  };
  const silence = ({ silenceMeans }: EventValues) =>
    silenceMeans === 'no' ? m.new_silence_no() : m.new_silence_open();
  const rows: [string, (values: EventValues) => string][] = [
    [m.design_theme(), design],
    [m.new_event_title(), ({ title }) => title],
    [m.new_highlight(), ({ highlight = '' }) => highlight],
    [m.new_host_name(), ({ hostName }) => hostName],
    [m.new_start(), ({ startDate, startTime }) => at(startDate, startTime)],
    [m.new_end(), ({ endDate, endTime }) => at(endDate, endTime)],
    [m.new_location(), ({ location }) => location],
    [m.new_address(), ({ address }) => address],
    [m.new_description(), ({ description }) => description],
    [m.new_companions(), ({ maxCompanions }) => maxCompanions],
    [m.new_allow_maybe(), ({ allowMaybe }) => (allowMaybe ? m.response_yes() : m.response_no())],
    [m.new_deadline(), ({ rsvpDate = '' }) => day(rsvpDate)],
    [m.new_silence(), silence],
    [m.new_time_zone(), ({ timeZone }) => timeZone.replaceAll('_', ' ')],
    [m.new_locale(), ({ locale }) => (isLocale(locale) ? languageName(locale) : locale)]
  ];
  return rows
    .map(([label, text]) => ({ label, stored: text(stored), entered: text(entered) }))
    .filter((it) => it.stored !== it.entered)
    .map((it) => ({
      ...it,
      stored: it.stored || m.edit_empty(),
      entered: it.entered || m.edit_empty()
    }));
}
