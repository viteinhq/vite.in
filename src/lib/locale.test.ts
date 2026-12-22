import { expect, test } from 'vitest';
import { invitationId, languageName, matchLocale } from '#lib/locale.ts';
import { guest_count } from '#lib/paraglide/messages.js';

test.each([
  ['de', 'de-CH'],
  ['de-CH', 'de-CH'],
  ['DE-at', 'de-CH'],
  ['en', 'en-GB'],
  ['en-US', 'en-GB'],
  ['fr', undefined],
  ['den', undefined],
  ['*', undefined],
  ['', undefined]
])('the language tag %j leads to %s', (tag, locale) => {
  expect(matchLocale(tag)).toBe(locale);
});

test('each language is called by its own name', () => {
  expect(languageName('de-CH')).toBe('Deutsch');
  expect(languageName('en-GB')).toBe('English');
});

test.each([
  ['/e/a_B-1', 'a_B-1'],
  ['/e/a_B-1/', 'a_B-1'],
  ['/e/a_B-1/reply', 'a_B-1'],
  ['/e/a_B-1/hostel', 'a_B-1'],
  ['/e/a_B-1/host', undefined],
  ['/e/a_B-1/host/delete', undefined],
  ['/e/a;b', undefined],
  ['/e/', undefined],
  ['/', undefined],
  ['/x/e/a', undefined]
])('%s belongs to the invitation %s', (pathname, id) => {
  expect(invitationId(pathname)).toBe(id);
});

test.each([
  [0, '0 Gäste', '0 guests'],
  [1, '1 Gast', '1 guest'],
  [2, '2 Gäste', '2 guests'],
  [1000, "1'000 Gäste", '1,000 guests']
])('%i guests are counted in the right form', (count, german, english) => {
  expect(guest_count({ count }, { locale: 'de-CH' })).toBe(german);
  expect(guest_count({ count }, { locale: 'en-GB' })).toBe(english);
});
