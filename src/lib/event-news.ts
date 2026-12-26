import { eventDates } from './event-facts.ts';
import type { Phase } from './event-rules.ts';
import { formatMoment } from './event-time.ts';
import type { Locale } from './paraglide/runtime.js';

/** What an important change has replaced, as the database keeps it. */
interface Previous {
  startsAt: string;
  endsAt: string | null;
  timezone: string;
  locationName: string | null;
  address: string | null;
}
interface Details {
  startsAt: Date;
  endsAt: Date | null;
  timezone: string;
  locationName: string | null;
  address: string | null;
  previousDetails: Previous | null;
  detailsChangedAt: Date | null;
  cancelMessage: string | null;
  phase: Phase;
}

/** What has changed, with the old and the new value. Empty when there is none. */
export interface Difference {
  what: 'when' | 'zone' | 'place' | 'address';
  /** One line each. */
  before: string[];
  now: string[];
}
/** What guests have to know before anything else. */
export type EventNews =
  | { kind: 'cancelled'; message: string | null }
  | { kind: 'changed'; at: string; differences: Difference[] };

/**
 * What stands at the top of an invitation: that the event is cancelled, or its last important
 * change. Undefined when there is nothing to tell.
 */
export function eventNews(event: Details, locale: Locale): EventNews | undefined {
  if (event.phase === 'cancelled') return { kind: 'cancelled', message: event.cancelMessage };
  const { previousDetails: previous, detailsChangedAt: changedAt } = event;
  if (!previous || !changedAt) return undefined;
  const { when: before } = eventDates(
    ...([
      new Date(previous.startsAt),
      previous.endsAt === null ? null : new Date(previous.endsAt)
    ] as const),
    ...([previous.timezone, locale] as const)
  );
  const { when: now } = eventDates(event.startsAt, event.endsAt, event.timezone, locale);
  const zone = (timeZone: string) => [timeZone.replaceAll('_', ' ')];
  const text = (value: string | null) => (value ? [value] : []);
  const differences: Difference[] = [
    { what: 'when', before, now },
    { what: 'zone', before: zone(previous.timezone), now: zone(event.timezone) },
    { what: 'place', before: text(previous.locationName), now: text(event.locationName) },
    { what: 'address', before: text(previous.address), now: text(event.address) }
  ];
  const shown = differences.filter(({ before, now }) => before.join('\n') !== now.join('\n'));
  if (shown.length === 0) return undefined;
  const at = formatMoment(changedAt, event.timezone, locale);
  return { kind: 'changed', at, differences: shown };
}
