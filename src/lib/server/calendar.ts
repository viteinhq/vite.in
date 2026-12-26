import { matchLocale } from '#lib/locale.ts';
import { BRAND_NAME } from '#lib/brand.ts';
import { isVisible } from '#lib/form-text.ts';
import { m } from '#lib/paraglide/messages.js';
import { baseLocale } from '#lib/paraglide/runtime.js';
import { hasSecretLink } from '#lib/share.ts';
import type { Event } from './db/events.ts';

// Writes an event as a file for calendars, after RFC 5545. Calendars are often shared, so it only
// contains what everybody with the invitation may see, and no link that belongs to one person.

/** How long an event takes in a calendar when the host has not said it. */
const USUAL_DURATION = 3 * 60 * 60 * 1000;
/** The longest line, in bytes and without its end. */
const MAX_LINE = 75;

/** Characters that turn the direction of everything after them, also outside of their own text. */
const TURNING = /[\u202a-\u202e\u2066-\u2069]/g;

type Shown = Pick<
  Event,
  | ('publicId' | 'title' | 'hostName' | 'locale' | 'startsAt' | 'endsAt' | 'locationName')
  | ('address' | 'status' | 'calendarSequence' | 'updatedAt')
>;

/** The lines of a text as a calendar can show them, without the empty ones. */
function readableLines(text: string): string[] {
  return text
    .toWellFormed()
    .split(/[\r\n\v\f\u0085\u2028\u2029]+/)
    .map((line) =>
      line
        .replace(/\t/g, ' ')
        .replace(/\p{Cc}/gu, '')
        .replace(TURNING, '')
        .trim()
    )
    .filter(isVisible);
}

/** A text of the host in one line. Undefined when it is empty or contains a secret link. */
function ownText(text: string | null, separator = ' '): string | undefined {
  if (!text) return undefined;
  const line = readableLines(text).join(separator);
  // Also the result: what was left out may have hidden a link.
  return line && !hasSecretLink(text) && !hasSecretLink(line) ? line : undefined;
}

/** True when a secret link begins in one of the texts and ends in the other. */
const shareLink = (one: string | null, other: string | null) =>
  !!one && !!other && (hasSecretLink(`${one}\n${other}`) || hasSecretLink(`${other}\n${one}`));

/**
 * The texts of the host as the file shows them, each in one line. Without those that contain a
 * secret link, and without a place or a name that completes one of another text.
 */
function textsOf(event: Shown) {
  /** Whoever contains a whole link is missing already, and says nothing about the others. */
  const safe = (text: string | null) => (ownText(text) === undefined ? null : text);
  const [title, host] = [safe(event.title), safe(event.hostName)];
  const [name, address] = [safe(event.locationName), safe(event.address)];
  const completes = (one: string | null, ...others: (string | null)[]) =>
    others.some((other) => shareLink(one, other));
  const place = [ownText(name), ownText(address, ', ')].filter((part) => part !== undefined);
  return {
    title: ownText(title),
    host: completes(host, title, name, address) ? undefined : ownText(host),
    place: completes(name, address) || completes(title, name, address) ? '' : place.join(', ')
  };
}

/** Such as `20270612T160000Z`. */
const utc = (instant: Date) => instant.toISOString().replace(/[-:]|\.\d+/g, '');

/** With these signs, a text could end its property or begin another value. */
const escaped = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');

/** One property. A long one continues in the next lines, each with a space in front. */
function property(name: string, value: string): string {
  let result = '';
  let length = 0;
  for (const character of `${name}:${value}`) {
    const bytes = Buffer.byteLength(character);
    if (length + bytes > MAX_LINE) {
      result += '\r\n ';
      length = 1;
    }
    result += character;
    length += bytes;
  }
  return `${result}\r\n`;
}

/**
 * The file for one event. It has the language of the event and is the same for everybody.
 *
 * It names no `METHOD`: such a file is a copy of the event and no message about it. The method for
 * publishing would demand an `ORGANIZER` with an address, and the app knows none.
 */
export function calendarFile(event: Shown, origin: string): string {
  const { publicId, startsAt } = event;
  const locale = matchLocale(event.locale) ?? baseLocale;
  const link = `${origin}/e/${publicId}`;
  const isCancelled = event.status === 'cancelled';

  const { host, place, ...texts } = textsOf(event);
  const title = texts.title ?? m.calendar_untitled({}, { locale });
  const about = [...(host ? [m.invitation_from({ host }, { locale })] : []), link].join('\n');

  const start = utc(startsAt);
  const end = utc(event.endsAt ?? new Date(startsAt.getTime() + USUAL_DURATION));
  return [
    property('BEGIN', 'VCALENDAR'),
    property('VERSION', '2.0'),
    property('PRODID', `-//${BRAND_NAME}//Invitation//EN`),
    property('BEGIN', 'VEVENT'),
    // Never with the address of the instance, which may change. The public ID is random and unique.
    property('UID', `invitation-${publicId}`),
    property('SEQUENCE', String(event.calendarSequence)),
    // Without a method, this is the last change of the event and not the moment of the download.
    property('DTSTAMP', utc(event.updatedAt)),
    property('DTSTART', start),
    // An end has to be later than the start. Without one, the event ends when it begins.
    ...(end > start ? [property('DTEND', end)] : []),
    property('STATUS', isCancelled ? 'CANCELLED' : 'CONFIRMED'),
    property(
      'SUMMARY',
      escaped(isCancelled ? m.preview_cancelled({ text: title }, { locale }) : title)
    ),
    ...(place ? [property('LOCATION', escaped(place))] : []),
    property('DESCRIPTION', escaped(about)),
    property('URL', link),
    property('END', 'VEVENT'),
    property('END', 'VCALENDAR')
  ].join('');
}
