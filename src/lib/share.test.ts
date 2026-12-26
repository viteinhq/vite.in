import { expect, test } from 'vitest';
import {
  leaksSecretLink,
  mailTo,
  shareText,
  tidingsOf,
  tidingsText,
  whatsAppLink,
  type Tidings
} from './share.ts';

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

test.each<[Tidings, string, string]>([
  [
    'moved',
    'Neuer Termin: Sommerfest\nSamstag, 12. Juni 2027, 18:00 Uhr\nOrtszeit Europe/Zurich\nPasst es noch? Bestätige deine Antwort:',
    'New date: Sommerfest\nSaturday, 12 June 2027, 18:00\nLocal time Europe/Zurich\nDoes it still suit you? Confirm your response:'
  ],
  [
    'changed',
    'Geändert: Sommerfest\nSamstag, 12. Juni 2027, 18:00 Uhr\nWas neu ist, steht auf der Einladung:',
    'Changed: Sommerfest\nSaturday, 12 June 2027, 18:00\nThe invitation says what is new:'
  ],
  [
    'cancelled',
    'Abgesagt: Sommerfest\nGeplant war: Samstag, 12. Juni 2027, 18:00 Uhr\nAlles Weitere:',
    'Cancelled: Sommerfest\nIt was planned for Saturday, 12 June 2027, 18:00\nMore about it:'
  ],
  [
    'reinstated',
    'Findet doch statt: Sommerfest\nSamstag, 12. Juni 2027, 18:00 Uhr\nOrtszeit Europe/Zurich\nBist du dabei? Bestätige deine Antwort:',
    'Taking place after all: Sommerfest\nSaturday, 12 June 2027, 18:00\nLocal time Europe/Zurich\nAre you coming? Confirm your response:'
  ]
])('the text about an event that is %s has the language of the event', (tidings, de, en) => {
  expect(tidingsText(tidings, event, 'de-CH', TOKEN)).toBe(de);
  expect(tidingsText(tidings, event, 'en-GB', TOKEN)).toBe(en);
  // A title with the link of the host stays out.
  expect(tidingsText(tidings, { ...event, title: LINK }, 'en-GB', TOKEN)).not.toContain(TOKEN);
});

test('the text about something else keeps asking for a confirmation that is missing', () => {
  const [first, second, third] = [1, 2, 3].map((day) => new Date(`2027-05-0${day}T10:00:00Z`));
  const later = { ...event, reinstatedAt: null, rescheduledAt: null, detailsChangedAt: third };
  const moved = { ...later, rescheduledAt: first };
  expect(tidingsText('pending', moved, 'de-CH', TOKEN)).toBe(
    'Geändert: Sommerfest\nNeuer Termin: Samstag, 12. Juni 2027, 18:00 Uhr\nOrtszeit Europe/Zurich\nPasst es noch? Bestätige deine Antwort:'
  );
  expect(tidingsText('pending', moved, 'en-GB', TOKEN)).toBe(
    'Changed: Sommerfest\nNew date: Saturday, 12 June 2027, 18:00\nLocal time Europe/Zurich\nDoes it still suit you? Confirm your response:'
  );
  // The date is the one that everybody knows.
  expect(tidingsText('pending', { ...later, reinstatedAt: second }, 'de-CH', TOKEN)).toBe(
    'Geändert: Sommerfest\nSamstag, 12. Juni 2027, 18:00 Uhr\nOrtszeit Europe/Zurich\nBist du dabei? Bestätige deine Antwort:'
  );
  // It has moved before the cancellation, so it was announced already.
  expect(tidingsText('pending', { ...moved, reinstatedAt: second }, 'de-CH', TOKEN)).toBe(
    'Geändert: Sommerfest\nSamstag, 12. Juni 2027, 18:00 Uhr\nOrtszeit Europe/Zurich\nBist du dabei? Bestätige deine Antwort:'
  );
});

test('the text names the time zone when that has changed, or when a date is to confirm', () => {
  const previous = (timezone: string) => ({
    ...{ startsAt: '2027-06-12T22:00:00.000Z', endsAt: null, timezone },
    ...{ locationName: null, address: null }
  });
  const text = (tidings: Tidings, timezone: string) =>
    tidingsText(tidings, { ...event, previousDetails: previous(timezone) }, 'de-CH', TOKEN);
  for (const tidings of ['moved', 'changed', 'cancelled', 'reinstated'] as const) {
    expect(text(tidings, 'America/New_York')).toContain('18:00 Uhr\nOrtszeit Europe/Zurich\n');
    // With a date to confirm, always: the zone may have changed before the last change.
    const isNamed = tidings === 'moved' || tidings === 'reinstated';
    expect(text(tidings, 'Europe/Zurich').includes('Ortszeit')).toBe(isNamed);
  }
  const elsewhere = { ...event, timezone: 'America/New_York' };
  expect(
    tidingsText('moved', { ...elsewhere, previousDetails: previous('UTC') }, 'en-GB', TOKEN)
  ).toContain('\nLocal time America/New York\n');
});

test('the last thing that has happened is what a host has to tell', () => {
  const [first, second] = [new Date('2027-05-01T10:00:00Z'), new Date('2027-05-02T10:00:00Z')];
  const none = { ...event, detailsChangedAt: null, rescheduledAt: null, reinstatedAt: null };
  const of = (values: Partial<Parameters<typeof tidingsOf>[0]>, isConfirmed = true) =>
    tidingsOf({ ...none, phase: 'open', ...values }, isConfirmed);
  expect(of({})).toBeUndefined();
  expect(of({ detailsChangedAt: first })).toBe('changed');
  expect(of({ detailsChangedAt: first, rescheduledAt: first })).toBe('moved');
  // Another place, after the date.
  expect(of({ detailsChangedAt: second, rescheduledAt: first })).toBe('changed');
  expect(of({ detailsChangedAt: second, rescheduledAt: first }, false)).toBe('pending');
  expect(of({ detailsChangedAt: second, reinstatedAt: first }, false)).toBe('pending');
  expect(of({ detailsChangedAt: first, rescheduledAt: first }, false)).toBe('moved');
  expect(of({ detailsChangedAt: first, reinstatedAt: second }, false)).toBe('reinstated');
  expect(of({ detailsChangedAt: first, rescheduledAt: first, reinstatedAt: second })).toBe(
    'reinstated'
  );
  expect(of({ detailsChangedAt: second, rescheduledAt: second, reinstatedAt: first })).toBe(
    'moved'
  );
  expect(of({ reinstatedAt: first, phase: 'closed' })).toBe('reinstated');
  expect(of({ detailsChangedAt: first, phase: 'cancelled' })).toBe('cancelled');
  // Nobody can act on it any more.
  expect(of({ detailsChangedAt: first, phase: 'started' })).toBeUndefined();
});
