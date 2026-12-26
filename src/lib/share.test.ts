import { expect, test } from 'vitest';
import { leaksSecretLink, mailTo, shareText, whatsAppLink } from './share.ts';

// Invented, but as long as a real one.
const TOKEN = 'Ab3_-'.repeat(8) + 'xyz';
const LINK = `https://party.example/h/${TOKEN}`;
const INVITATION = 'https://party.example/e/abc123';
const event = {
  title: 'Sommerfest',
  startsAt: new Date('2027-06-12T16:00:00Z'),
  timezone: 'Europe/Zurich'
};
const textOf = (href: string) => new URL(href).searchParams.get('text');

test('the text has the language of the event', () => {
  expect(shareText(event, 'de-CH', TOKEN)).toBe(
    'Du bist eingeladen: Sommerfest\nSamstag, 12. Juni 2027, 18:00 Uhr\nAlles Weitere und deine Antwort:'
  );
  expect(shareText(event, 'en-GB', TOKEN)).toBe(
    'You are invited: Sommerfest\nSaturday, 12 June 2027, 18:00\nAll the details and your reply:'
  );
});

test('the link to WhatsApp contains the text and the invitation, whatever is in it', () => {
  for (const text of ['A & B #1 + 50% = ?', '\u{1F389} День\n"<b>"', 'a\ud83c', '']) {
    const href = whatsAppLink(text, INVITATION);
    expect(href).toMatch(/^https:\/\/wa\.me\/\?text=[\w%.!~*'()-]+$/);
    expect(textOf(href)).toBe(`${text.toWellFormed()}\n${INVITATION}`.trim());
  }
});

test.each([
  ['itself', LINK],
  ['its secret part', `Hi ${TOKEN}!`],
  ['with spaces', LINK.split('').join(' ')],
  ['with characters that nobody sees', LINK.split('').join('\u200b')],
  ['over several lines', LINK.replace(/(.{10})/g, '$1\n')],
  ['encoded', encodeURIComponent(LINK)],
  ['with encoded letters', LINK.replaceAll('A', '%41')],
  ['encoded twice', encodeURIComponent(LINK.replaceAll('A', '%41'))],
  [
    'in wide letters',
    LINK.replace(/[A-Za-z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0))
  ],
  ['of another event', 'https://party.example/h/' + 'z'.repeat(43)],
  ['of a guest', 'https://party.example/r/' + 'z'.repeat(43)],
  ['of a guest, with text in the next line', `https://a.example/r/${'z'.repeat(43)}\nHello`],
  ['of a guest, with something behind it', `https://a.example/r/${'z'.repeat(43)}?a=b`],
  ['of a guest, over two lines', `https://a.example/r/${'z'.repeat(20)}\n${'z'.repeat(23)}`],
  ['of a guest, in italics', `_https://a.example/r/${'z'.repeat(43)}_`],
  ['of a guest, between other marks', `*_https://a.example/r/${'z'.repeat(43)}_-_* Hello`],
  ['with more characters behind it', `${LINK}and-more`]
])('a secret link is found: %s', (_, text) => {
  expect(leaksSecretLink(`Come!\n${text}`, TOKEN)).toBe(true);
});

test('any other text is fine', () => {
  for (const text of [
    ...['', 'Come!', INVITATION, 'https://party.example/h/', '100 % fun', '%', '%zz'],
    'https://maps.example/r/short',
    'https://blog.example/a/how-we-celebrated-our-summer-party-in-the-old-garden',
    `https://blog.example/h/${'z'.repeat(44)}\nHello`
  ]) {
    expect(leaksSecretLink(text, TOKEN)).toBe(false);
  }
});

test('a title with a secret link is not part of the text', () => {
  const text = shareText({ ...event, title: LINK.split('').join('\u200b') }, 'en-GB', TOKEN);
  expect(leaksSecretLink(text, TOKEN)).toBe(false);
  expect(text).toContain('Saturday, 12 June 2027');
});

test('an e-mail contains exactly its subject and its text', () => {
  const href = mailTo('A & B?', `Line\n${LINK}`);
  const { protocol, pathname, searchParams } = new URL(href);
  expect([protocol, pathname]).toEqual(['mailto:', '']);
  expect(Object.fromEntries(searchParams)).toEqual({ subject: 'A & B?', body: `Line\r\n${LINK}` });
});
