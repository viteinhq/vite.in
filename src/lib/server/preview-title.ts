// What the picture for chats leaves out of every title, whatever the font of the template has. Two
// titles with the same result have the same picture.

export const segments = (text: string) =>
  Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment);

export const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u20e3/u;
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}]/gu;
/** No font of a template has a character from here on. */
const PICTURES = /[\u{1f000}-\u{1faff}]/u;

/** The title without emojis and without characters that nobody sees. */
export function plainTitle(title: string): string {
  let result = '';
  for (const segment of segments(title.replace(/\s/g, ' ').normalize('NFC'))) {
    const plain = segment.replace(INVISIBLE, '');
    // Some signs, such as ©, count as an emoji, but are part of the fonts.
    if (EMOJI.test(segment) && (plain !== segment || PICTURES.test(plain))) continue;
    result += plain;
  }
  return result.replace(/ +/g, ' ').trim();
}
