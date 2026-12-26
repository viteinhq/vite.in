import { formatEventDate, formatEventTime } from './event-time.ts';
import { m } from './paraglide/messages.js';
import type { Locale } from './paraglide/runtime.js';

// Texts and addresses with which a host passes an invitation on. The server sends nothing.

/**
 * The secret part of a link has exactly 43 characters, see `token.ts` on the server. Behind it can
 * stand what marks a text in chats, such as `_` for italics.
 */
const SECRET_LINK = /\/[hra]\/[\w-]{43}[_-]*(?![\w-])/;
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}]/gu;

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
  if (plain.replace(/[^\w-]/g, '').includes(token)) return true;
  // Of others, only what is written as a link. Any words after `/h/` would look like one otherwise.
  // What nobody sees can stand inside of a link or end it, such as a line break.
  return ['', ' '].some((between) => SECRET_LINK.test(plain.replace(INVISIBLE, between)));
}

interface Shared {
  title: string;
  startsAt: Date;
  timezone: string;
}

/** The text for a message, in the language of the event. The link comes after it. */
export function shareText(
  { title, startsAt, timezone }: Shared,
  locale: Locale,
  token: string
): string {
  const date = formatEventDate(startsAt, timezone, locale);
  const time = formatEventTime(startsAt, timezone, locale);
  const lines = [
    m.share_message_title({ title }, { locale }),
    m.event_start({ date, time }, { locale }),
    m.share_message_link({}, { locale })
  ];
  const text = lines.join('\n');
  return leaksSecretLink(text, token) ? lines.slice(1).join('\n') : text;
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
