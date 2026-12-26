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
  ['a status that is possible again', { problems: { status: 'unavailable' } }, NOT_STORED],
  ['a status', { choices: ['maybe', 'no'] }, undefined],
  [
    'no status',
    { values: { ...VALUES, status: undefined }, problems: { status: 'missing' } },
    undefined
  ],
  [
    'no status, and companions',
    {
      values: { ...VALUES, status: undefined, companionAdults: '1' },
      problems: { status: 'missing' }
    },
    LEFT_OUT
  ],
  [
    'a name, and companions',
    { values: { ...VALUES, name: '', companionAdults: '1' }, problems: { name: true } },
    LEFT_OUT
  ],
  ['companions with fields', { maxCompanions: 1, problems: { companions: true } }, undefined]
])('a rejected form always says why, and has one focus: %s', (_, props, message) => {
  const body = show({ rejected: true, ...props });
  expect(count(body, 'autofocus')).toBe(1);
  for (const text of [NOT_STORED, LEFT_OUT])
    expect(count(body, text)).toBe(text === message ? 1 : 0);
});

// The advice names only what the guest can choose now, in one message.
test.each<[string, Props, string]>([
  [
    'only no',
    { choices: ['no'] },
    'This answer is no longer possible. You can only choose “No” now.'
  ],
  [
    'only no, with companions, their names and questions',
    {
      choices: ['no'],
      questions: [{ id: 'q', label: 'Food', type: 'text', options: null, required: true }],
      values: { ...VALUES, companionAdults: '2', adultNames: 'Noah' },
      problems: { status: 'unavailable', companions: true, answers: { q: 'missing' } }
    },
    'This answer is no longer possible. You can only choose “No” now.'
  ],
  [
    'the stored maybe',
    { choices: ['maybe', 'no'] },
    'This answer is no longer possible. Choose “Maybe” or “No”.'
  ],
  [
    'the stored maybe, with companions',
    { choices: ['maybe', 'no'], values: { ...VALUES, companionAdults: '2' } },
    'This answer is no longer possible, and you can no longer bring anybody. Choose “Maybe” without companions or “No”.'
  ],
  [
    'yes, because maybe is switched off, with companions',
    {
      choices: ['yes', 'no'],
      values: { ...VALUES, status: 'maybe', companionChildren: '1' }
    },
    'This answer is no longer possible, and you can no longer bring anybody. Choose “Yes” without companions or “No”.'
  ]
])('says what is left when an answer is no longer possible: %s', (_, props, message) => {
  const body = show({ rejected: true, ...props });
  expect(count(body, message)).toBe(1);
  expect(count(body, 'autofocus')).toBe(1);
  for (const other of [NOT_STORED, LEFT_OUT, m.answer_missing()]) expect(body).not.toContain(other);
});

test('a guest who can only decline hears nothing about companions', () => {
  const values = { ...VALUES, status: undefined, companionAdults: '2' };
  const props = { choices: ['no' as const], values, problems: { status: 'missing' as const } };
  const body = show({ rejected: true, ...props });
  expect(body).not.toContain(LEFT_OUT);
  expect(count(body, 'autofocus')).toBe(1);
});

test('a guest who declines hears nothing about companions, and a new form nothing at all', () => {
  const declined = { ...VALUES, status: 'no' as const, companionAdults: '2' };
  expect(show({ values: declined })).not.toContain(LEFT_OUT);
  expect(show({ values: undefined })).not.toMatch(/role="alert"|autofocus/);
});

// The host has lowered the limit and switched off the answer. Without scripts, a browser would keep
// the guest from sending anything, also «No», without a word at the right place.
test.each([
  ['the number of adults', { companionAdults: '3' }],
  ['the number of children', { companionChildren: '3' }],
  ['only the sum', { companionAdults: '2', companionChildren: '1' }]
])('says at once that there are too many companions, too: %s', (_, companions) => {
  const values = { ...VALUES, status: 'maybe' as const, ...companions };
  const problems = { status: 'unavailable' as const };
  const props = { choices: ['yes', 'no'] as const, maxCompanions: 2, values, problems };
  const body = show({ rejected: true, ...props, choices: [...props.choices] });
  expect(count(body, m.response_companions_problem({ max: 2 }))).toBe(1);
  expect(count(body, m.response_status_unavailable({ first: 'Yes', second: 'No' }))).toBe(1);
  expect(count(body, 'autofocus')).toBe(1);
  expect(body.indexOf('autofocus')).toBeLessThan(body.indexOf('name="name"'));
  expect(body).toMatch(/<form[^>]* novalidate/);
});

test('companions within the limit are no problem, and the browser checks the form', () => {
  const values = { ...VALUES, companionAdults: '1', companionChildren: '1' };
  const body = show({ rejected: true, maxCompanions: 2, values });
  expect(body).not.toContain(m.response_companions_problem({ max: 2 }));
  expect(body).not.toMatch(/<form[^>]* novalidate/);
});

test('a form that was not rejected names an answer that is gone, without the focus', () => {
  const body = show({ rejected: false, choices: ['maybe', 'no'] });
  expect(count(body, m.response_status_unavailable({ first: 'Maybe', second: 'No' }))).toBe(1);
  expect(body).not.toContain('autofocus');
});
