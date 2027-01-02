import { encode } from 'uqr';
import { formatDay } from '#lib/deadline.ts';
import { eventFacts } from '#lib/event-facts.ts';
import { may } from '#lib/event-rules.ts';
import { toLocal } from '#lib/event-time.ts';
import { matchLocale } from '#lib/locale.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Locale } from '#lib/paraglide/runtime.js';
import { designOf, type Design } from '#lib/ui/themes.ts';
import { error, type RequestEvent } from '@sveltejs/kit';
import { requirePublished } from './host-page.ts';

// The invitation on paper, for guests without a phone. Its texts have the language of the event.

/** A QR code as one path in a square of `size` modules, without the free space around it. */
export interface QrCode {
  size: number;
  path: string;
}
export interface PrintCard {
  design: Design;
  locale: Locale;
  title: string;
  when: string[];
  place?: string;
  address?: string;
  host: string;
  deadline?: string;
  /** The full address of the invitation, and the same as a code. */
  invitation: string;
  code: QrCode;
  /** People can respond there, and not only view it. */
  canReply: boolean;
  /** How large the text is, see `SIZES`. */
  size: number;
}

export function qrCode(text: string): QrCode {
  // Stays readable when a seventh of it is dirty or folded.
  const { data, size } = encode(text, { ecc: 'M', border: 0 });
  const path = data
    .flatMap((row, y) => {
      const line = row.map((isDark) => (isDark ? '1' : ' ')).join('');
      // Neighbours are one shape, so that no printer leaves a gap between them.
      return [...line.matchAll(/1+/g)].map(({ 0: { length }, index }) =>
        [`M${index} ${y}`, `h${length}`, 'v1', `h${-length}`, 'z'].join('')
      );
    })
    .join('');
  return { size, path };
}

/** Title and text in millimetres, from large to small. `Card.svelte` has the same steps. */
export const SIZES: [title: number, text: number][] = [
  [13, 4.2],
  [10.5, 4],
  [8.5, 3.8],
  [7, 3.5],
  [5.6, 3.2],
  [4.6, 2.8],
  [4, 2.4],
  [3.4, 2.1]
];
/** The place for the texts above the code, in millimetres. */
const WIDTH = 84;
const HEIGHT = 76;

/** Characters that need much more room than others: capital letters, emojis and most scripts. */
const WIDE = /[\p{Lu}\p{Extended_Pictographic}mw@%—]/u;
const NARROW =
  /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Common}\p{Script=Inherited}]/u;
const isWide = (character: string) => WIDE.test(character) || !NARROW.test(character);
const widthOf = (text: string) =>
  Array.from(text).reduce((sum, character) => sum + (isWide(character) ? 1 : 0.53), 0);

/** How many lines a text needs at most. Longer words break anywhere. */
function linesOf(text: string, size: number): number {
  const room = WIDTH / size;
  let lines = 1;
  let used = 0;
  for (const word of text.split(/\s+/)) {
    const width = widthOf(word);
    if (used > 0 && used + 0.3 + width > room) {
      lines++;
      used = 0;
    }
    lines += Math.floor(width / room);
    used += (used > 0 ? 0.3 : 0) + (width % room);
  }
  return lines;
}

/**
 * Finds the largest text with which everything has room on the card. This is an estimate: what does
 * not fit after all is cut off at the end, see `.texts` in `Card.svelte`.
 */
export function sizeFor(title: string, blocks: string[]): number {
  const found = SIZES.findIndex(([large, small]) => {
    const lines = blocks
      .flatMap((block) => block.split('\n'))
      .reduce((sum, line) => sum + linesOf(line, small), 0);
    // The height of the lines, with some space before every block.
    const text = (lines * 1.4 + blocks.length * 0.5) * small;
    return linesOf(title, large) * large * 1.05 + text <= HEIGHT;
  });
  return found < 0 ? SIZES.length - 1 : found;
}

/** An address with a few lines keeps them. With more, they follow each other. */
const addressOf = (address: string) => {
  const lines = address
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.join(lines.length > 4 ? ', ' : '\n');
};

/** What both pages for printing need. Only the host sees them, and only once guests can respond. */
export async function printCard(event: RequestEvent<{ public_id: string }>) {
  const { hosted } = await requirePublished(event);
  // Nobody should hand out an invitation to something that does not take place.
  if (!may('print', hosted.phase)) error(404);
  const locale = matchLocale(hosted.locale) ?? event.locals.locale;
  const { title, when, location, address, hostName } = eventFacts(hosted, locale);
  const { rsvpDate, startsAt, timezone } = hosted;
  const year = toLocal(startsAt, timezone).date.slice(0, 4);
  const invitation = `${event.url.origin}/e/${hosted.publicId}`;
  const texts = {
    when,
    place: location ?? undefined,
    address: address ? addressOf(address) : undefined,
    host: m.invitation_from({ host: hostName }, { locale }),
    deadline: rsvpDate
      ? m.invitation_deadline({ date: formatDay(rsvpDate, locale, year) }, { locale })
      : undefined
  };
  const blocks = [when.join('\n'), location, texts.address, texts.host, texts.deadline];
  const card: PrintCard = {
    ...{ design: designOf(hosted.theme, hosted.themeVariant), locale, title, ...texts },
    ...{
      invitation,
      code: qrCode(invitation),
      canReply: hosted.openReplies,
      size: sizeFor(
        title,
        blocks.filter((block) => block != null)
      )
    }
  };
  return { card };
}
