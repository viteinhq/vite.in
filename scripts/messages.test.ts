import { expect, test } from 'vitest';
import { findProblems } from './messages.ts';

const plural = (match: Record<string, string>) => [
  { declarations: ['input count', 'local form = count: plural'], selectors: ['form'], match }
];

test('accepts complete translations', () => {
  const guests = plural({ 'form=one': '1 Gast', 'form=other': '{count} Gäste' });
  expect(
    findProblems({
      'de-CH': { $schema: 'x', title: 'Strasse', form: { name: 'Name' }, guests },
      'en-GB': { title: 'Street', form: { name: 'Name' }, guests }
    })
  ).toEqual([]);
});

test('reports a missing text in every language, also in groups', () => {
  expect(
    findProblems({
      'de-CH': { title: 'Titel' },
      'en-GB': { form: { name: 'Name' } }
    })
  ).toEqual(['de-CH: form.name is missing', 'en-GB: title is missing']);
});

test.each([[''], [' '], [null], [[]], [plural({ 'form=one': '', 'form=other': 'x' })]])(
  'reports the empty text %j',
  (title) => {
    expect(findProblems({ 'en-GB': { title } })).toContain('en-GB: title is empty');
  }
);

test('reports a missing plural form', () => {
  expect(findProblems({ 'de-CH': { guests: plural({ 'form=other': 'Gäste' }) } })).toEqual([
    'de-CH: guests has no form for "one"'
  ]);
  expect(findProblems({ 'de-CH': { guests: plural({ 'form=*': 'Gäste' }) } })).toEqual([]);
});

test.each(['Straße', 'STRAẞE', plural({ 'form=*': 'Straße' })])(
  'reports ß in German only: %j',
  (street) => {
    expect(findProblems({ 'de-CH': { street }, 'en-GB': { street } })).toEqual([
      'de-CH: street contains ß, write ss'
    ]);
  }
);
