import { lastChange, type Changes } from './confirmation.ts';
import type { Phase } from './event-rules.ts';
import { formatEventDate, formatEventTime } from './event-time.ts';
import { m } from './paraglide/messages.js';
import type { Locale } from './paraglide/runtime.js';

// Texts and addresses with which a host passes an invitation on. The server sends nothing.

/**
 * What can stand between two characters of a link without being a part of it: signs that nobody
 * sees, and a line break with the spaces around it. `gapless` leaves one sign of it.
 */
const GAP = '[\\n\\u200b]?';
const SLASH = '[/\\\\]';
/**
 * The secret part of a link has exactly 43 characters, see `token.ts` on the server. Behind it can
 * stand what marks a text in chats, such as `_` for italics. Browsers also follow a link with more
 * slashes, and with dots that stand for the same place.
 */
const SECRET_LINK = new RegExp(
  `${SLASH}${GAP}[hrpa](?:${GAP}(?:\\.${GAP})?${SLASH})+${GAP}` +
    `((?:[\\w-]${GAP}){42}[\\w-])[_-]*(?![\\w-])`,
  'g'
);
const UNSEEN = '\\p{Default_Ignorable_Code_Point}\\p{Cf}\\p{Cc}';
const INVISIBLE = new RegExp(`[${UNSEEN}]`, 'gu');
const BETWEEN = new RegExp(`[${UNSEEN}\\p{Z}]+`, 'gu');
const BREAK = /[\r\n\v\f\u0085\u2028\u2029]/;

/** Leaves one sign of everything between two characters: a line break, a space or an invisible one. */
const gapless = (text: string) =>
  text.replace(BETWEEN, (between) =>
    BREAK.test(between) ? '\n' : /\p{Z}/u.test(between) ? ' ' : '\u200b'
  );

/** A word in each of many lines, such as a list of things to bring. No secret looks like that. */
const isList = (secret: string) => {
  const lines = secret.replaceAll('\u200b', '').split('\n');
  return lines.length > 3 && lines.every((line) => /^(?:[A-Z]?[a-z-]*|[A-Z-]+)$/.test(line));
};

/** Resolves characters that are written with a percent sign, as often as that is nested. */
function decoded(text: string): string {
  let result = text;
  for (let round = 0; round < 5 && result.includes('%'); round++) {
    result = result.replace(/%([\da-f]{2})/gi, (_, code: string) =>
      String.fromCharCode(parseInt(code, 16))
    );
  }
  return result;
}

/**
 * True for a text with a link that only one person may have, such as the one of the host. Also when
 * something stands between its characters, or when they are written in another way.
 */
export function leaksSecretLink(text: string, token: string): boolean {
  const plain = decoded(text.normalize('NFKC')).normalize('NFKC');
  return plain.replace(/[^\w-]/g, '').includes(token) || hasSecretLink(text);
}

/**
 * The same for a caller who knows no token. So it only finds what is written as a link. Any words
 * after `/h/` would look like one otherwise.
 */
export function hasSecretLink(text: string): boolean {
  const plain = decoded(text.normalize('NFKC')).normalize('NFKC');
  // The second one takes out everything that nobody sees, without looking for lists.
  return [gapless(plain), plain.replace(INVISIBLE, '')].some((written, index) =>
    [...written.matchAll(SECRET_LINK)].some(([, secret = '']) => index === 1 || !isList(secret))
  );
}

interface Shared {
  title: string;
  startsAt: Date;
  timezone: string;
}

/** What the link in a message leads to: the invitation for everybody, also without a form, or one for a household. */
type Destination = 'open' | 'view' | 'personal';
const LAST_LINES = {
  open: m.share_message_link,
  view: m.share_message_view,
  personal: m.link_to_reply
};

/** The text for a message, in the language of the event. The link comes after it. */
export function shareText(
  { title, startsAt, timezone }: Shared,
  locale: Locale,
  token: string,
  destination: Destination = 'open'
): string {
  const date = formatEventDate(startsAt, timezone, locale);
  const time = formatEventTime(startsAt, timezone, locale);
  const lines = [
    m.share_message_title({ title }, { locale }),
    m.event_start({ date, time }, { locale }),
    LAST_LINES[destination]({}, { locale })
  ];
  const text = lines.join('\n');
  return leaksSecretLink(text, token) ? lines.slice(1).join('\n') : text;
}

interface Changed extends Shared {
  phase: Phase;
  detailsChangedAt: Date | null;
  rescheduledAt: Date | null;
  reinstatedAt: Date | null;
}
/**
 * What a host has to tell the guests, because nobody else does. `pending` when something else has
 * changed since the date, and somebody still has to confirm that.
 */
export type Tidings = 'cancelled' | 'reinstated' | 'moved' | 'changed' | 'pending';

/** The last thing that has happened. Undefined when there is nothing to tell, or nobody can act on it. */
export function tidingsOf(event: Changed, isConfirmed: boolean): Tidings | undefined {
  if (event.phase === 'cancelled') return 'cancelled';
  if (event.phase !== 'open' && event.phase !== 'closed') return undefined;
  const { detailsChangedAt, reinstatedAt, rescheduledAt } = event;
  if (!detailsChangedAt && !reinstatedAt) return undefined;
  // The start has moved with the last change, or before it.
  const isMoved = rescheduledAt?.getTime() === detailsChangedAt?.getTime();
  const last = lastChange({ rescheduledAt: detailsChangedAt, reinstatedAt })?.reason;
  if (last === 'reinstated') return last;
  return isMoved ? 'moved' : isConfirmed ? 'changed' : 'pending';
}

/**
 * The text with which the host passes this on, in the language of the event. It names the date that
 * applies now, but neither a place nor what was before. It names the time zone when that has changed
 * or when a date is to confirm, because the date can look the same. The link of the invitation comes after it.
 */
export function tidingsText(
  tidings: Tidings,
  event: Shared & Partial<Changes> & { previousDetails?: { timezone: string } | null },
  locale: Locale,
  token: string
): string {
  const { title, startsAt, timezone } = event;
  const date = formatEventDate(startsAt, timezone, locale);
  const time = formatEventTime(startsAt, timezone, locale);
  const when = m.event_start({ date, time }, { locale });
  const isBack =
    lastChange({ rescheduledAt: null, reinstatedAt: null, ...event })?.reason === 'reinstated';
  // Whoever confirms a date has to know the zone, and it may have changed before the last change.
  const namesZone =
    ['moved', 'reinstated', 'pending'].includes(tidings) ||
    (!!event.previousDetails && event.previousDetails.timezone !== timezone);
  const [heading, last] = {
    cancelled: [m.tell_cancelled, m.tell_cancelled_link] as const,
    reinstated: [m.tell_reinstated, m.tell_reinstated_link] as const,
    moved: [m.tell_moved, m.tell_moved_link] as const,
    changed: [m.tell_changed, m.tell_changed_link] as const,
    pending: [m.tell_changed, isBack ? m.tell_reinstated_link : m.tell_moved_link] as const
  }[tidings];
  const lines = [
    tidings === 'cancelled'
      ? m.tell_cancelled_when({ when }, { locale })
      : tidings === 'pending' && !isBack
        ? m.tell_new_date({ when }, { locale })
        : when,
    ...(namesZone
      ? [m.event_time_zone({ timeZone: timezone.replaceAll('_', ' ') }, { locale })]
      : []),
    last({}, { locale })
  ];
  const text = [heading({ title }, { locale }), ...lines].join('\n');
  return leaksSecretLink(text, token) ? lines.join('\n') : text;
}

/** Half a character, which some browsers let through, has no place in an address. */
const encode = (text: string) => encodeURIComponent(text.toWellFormed());

/** The text with the link of the invitation at its end. */
export const messageOf = (text: string, invitation: string): string =>
  `${text}\n${invitation}`.trim();

/** Opens WhatsApp with a message. Only a click on it connects to somebody else. */
export const whatsAppLink = (text: string, invitation: string): string =>
  `https://wa.me/?text=${encode(messageOf(text, invitation))}`;

/** Opens the mail program of the visitor with a new message. */
export const mailTo = (subject: string, body: string): string =>
  `mailto:?subject=${encode(subject)}&body=${encode(body.replace(/\n/g, '\r\n'))}`;
