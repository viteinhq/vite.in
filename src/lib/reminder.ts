import { lastChange, type Changes } from './confirmation.ts';
import { formatDay } from './deadline.ts';
import { formatEventDate, formatEventTime, toLocal } from './event-time.ts';
import { m } from './paraglide/messages.js';
import type { Locale } from './paraglide/runtime.js';
import { leaksSecretLink } from './share.ts';

// Texts with which a host reminds guests, in the language of the event. They name nobody, and the
// link of the invitation comes after them. The server sends nothing.

/** Why somebody is reminded: no response, an undecided one, or one for another date. */
export type Occasion = 'open' | 'maybe' | 'unconfirmed';

interface Event extends Changes {
  title: string;
  startsAt: Date;
  timezone: string;
  rsvpDate: string | null;
  /** The deadline is over. */
  late: boolean;
  silenceMeans: 'open' | 'no';
  /** The open link takes responses, and does not only show the invitation. */
  openReplies?: boolean;
}

/** Where the event stands for somebody who has not responded. */
function askFor({ rsvpDate, late, silenceMeans, startsAt, timezone }: Event, locale: Locale) {
  if (rsvpDate === null) return { kind: 'free', date: '' } as const;
  if (late) return { kind: silenceMeans === 'no' ? 'declined' : 'late', date: '' } as const;
  const yearOfEvent = toLocal(startsAt, timezone).date.slice(0, 4);
  return { kind: 'until', date: formatDay(rsvpDate, locale, yearOfEvent) } as const;
}

/** When it is. A date to confirm comes with its time zone, because it can look the same. */
function whenLines({ startsAt, timezone }: Event, locale: Locale, namesZone: boolean): string[] {
  const date = formatEventDate(startsAt, timezone, locale);
  const time = formatEventTime(startsAt, timezone, locale);
  const when = m.event_start({ date, time }, { locale });
  const timeZone = timezone.replaceAll('_', ' ');
  return namesZone ? [when, m.event_time_zone({ timeZone }, { locale })] : [when];
}

/** A title with a secret link is left out. */
const join = (heading: string, lines: string[], token: string) => {
  const text = [heading, ...lines].join('\n');
  return leaksSecretLink(text, token) ? lines.join('\n') : text;
};

const isBack = (event: Event) => lastChange(event)?.reason === 'reinstated';

/** The text for a household, or for one person. It fits to both. */
export function reminderText(
  occasion: Occasion,
  event: Event,
  locale: Locale,
  token: string
): string {
  const { title } = event;
  const when = whenLines(event, locale, occasion === 'unconfirmed');
  if (occasion === 'unconfirmed') {
    const [heading, ask] = isBack(event)
      ? [m.tell_reinstated, m.reminder_reinstated]
      : [m.tell_moved, m.reminder_moved];
    return join(heading({ title }, { locale }), [...when, ask({}, { locale })], token);
  }
  const { kind, date } = askFor(event, locale);
  const ask =
    occasion === 'maybe'
      ? m.reminder_maybe({}, { locale })
      : {
          free: () => m.reminder_open({}, { locale }),
          until: () => m.reminder_open_until({ date }, { locale }),
          late: () => m.reminder_open_late({}, { locale }),
          declined: () => m.reminder_open_declined({}, { locale })
        }[kind]();
  return join(m.reminder_title({ title }, { locale }), [...when, ask], token);
}

/**
 * One text for everybody in a group, about all that is still missing. It names the personal link where
 * only that one takes responses, but never contains one.
 */
export function groupReminder(
  occasions: readonly Occasion[],
  event: Event,
  locale: Locale,
  token: string
): string {
  const { kind, date } = askFor(event, locale);
  const withWhich = event.openReplies === false ? [m.personal_only({}, { locale })] : [];
  const asks: Record<Occasion, () => string> = {
    open: () =>
      [
        {
          free: () => m.reminder_group_open({}, { locale }),
          until: () => m.reminder_group_open_until({ date }, { locale }),
          late: () => m.reminder_group_open_late({}, { locale }),
          declined: () => m.reminder_group_open_declined({}, { locale })
        }[kind](),
        ...withWhich
      ].join(' '),
    maybe: () => m.reminder_group_maybe({}, { locale }),
    unconfirmed: () =>
      (isBack(event) ? m.reminder_group_reinstated : m.reminder_group_moved)({}, { locale })
  };
  return join(
    m.reminder_group_title({ title: event.title }, { locale }),
    [
      ...whenLines(event, locale, occasions.includes('unconfirmed')),
      ...occasions.map((occasion) => asks[occasion]()),
      m.reminder_group_link({}, { locale })
    ],
    token
  );
}
