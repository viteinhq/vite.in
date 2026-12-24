import { createRawSnippet, type ComponentProps } from 'svelte';
import { render } from 'svelte/server';
import { expect, test } from 'vitest';
import { m } from '#lib/paraglide/messages.js';
import type { ResponseValues } from '#lib/response.ts';
import ResponseForm from './ResponseForm.svelte';

const VALUES: ResponseValues = {
  ...{ name: 'Mia', age: 'adult', status: 'yes', note: '' },
  ...{ companionAdults: '0', companionChildren: '0', adultNames: '', childNames: '', answers: {} }
};
type Props = Partial<ComponentProps<typeof ResponseForm>>;
const NOT_STORED = m.response_not_stored();
const LEFT_OUT = m.response_companions_none();

const show = (props: Props) =>
  render(ResponseForm, {
    props: {
      ...{ values: VALUES, choices: ['yes', 'maybe', 'no'], maxCompanions: 0, questions: [] },
      ...{ submitLabel: 'Send', children: createRawSnippet(() => ({ render: () => '<i></i>' })) },
      ...props
    }
  }).body;
const count = (text: string, part: string) => text.split(part).length - 1;

// The host can change the event again before the page is made, so any reason can be gone by then.
test.each<[string, Props, string | undefined]>([
  ['nothing', {}, NOT_STORED],
  ['only empty problems', { problems: {} }, NOT_STORED],
  ['a question that is gone', { problems: { answers: { gone: 'missing' } } }, NOT_STORED],
  ['companions without a trace', { problems: { companions: true } }, NOT_STORED],
  ['companions', { values: { ...VALUES, companionAdults: '1' } }, LEFT_OUT],
  ['a number that is none', { values: { ...VALUES, companionChildren: 'x' } }, LEFT_OUT],
  [
    'only names',
    { values: { ...VALUES, adultNames: 'Noah' }, problems: { adultNames: 'many' } },
    LEFT_OUT
  ],
  ['a name', { problems: { name: true } }, undefined],
  ['a status', { problems: { status: 'unavailable' } }, undefined],
  ['companions with fields', { maxCompanions: 1, problems: { companions: true } }, undefined]
])('a rejected form always says why, and has one focus: %s', (_, props, message) => {
  const body = show({ rejected: true, ...props });
  expect(count(body, 'autofocus')).toBe(1);
  for (const text of [NOT_STORED, LEFT_OUT])
    expect(count(body, text)).toBe(text === message ? 1 : 0);
});

test('a guest who declines hears nothing about companions, and a new form nothing at all', () => {
  const declined = { ...VALUES, status: 'no' as const, companionAdults: '2' };
  expect(show({ values: declined })).not.toContain(LEFT_OUT);
  expect(show({ values: undefined })).not.toMatch(/role="alert"|autofocus/);
});
