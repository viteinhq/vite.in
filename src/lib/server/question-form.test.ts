import { expect, test } from 'vitest';
import type { Question } from '#lib/question.ts';
import { questionValues, readQuestion } from '#lib/server/question-form.ts';

const read = (fields: Record<string, string | Blob>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return readQuestion(form, 'de-CH');
};
const lines = (count: number) =>
  Array.from({ length: count }, (_, i) => `Option ${i}`).join('\r\n');

test('reads each type, and ignores what does not belong to it', () => {
  const fields = { label: ' How\n? ', options: 'Cake\r\n\r\n Salad ', required: 'yes' };
  const shared = { label: 'How?', required: true };
  expect(read({ ...fields, type: 'text' }).input).toEqual({
    ...{ ...shared, type: 'text', options: null }
  });
  expect(read({ ...fields, type: 'yes_no' }).input).toEqual({
    ...{ ...shared, type: 'yes_no', options: null }
  });
  expect(read({ ...fields, type: 'choice' }).input).toEqual({
    ...{ ...shared, type: 'choice', options: ['Cake', 'Salad'] }
  });
});

test('the prepared question has a fixed text and is never required', () => {
  const { input, values } = read({ type: 'diet', label: 'Your illness?', required: 'yes' });
  expect(input).toEqual({
    ...{ type: 'diet', label: 'Allergien und Essenswünsche', options: null, required: false }
  });
  expect(values.required).toBe(false);
});

test('names every problem and keeps the values', () => {
  expect(read({}).problems).toEqual({ type: 'unknown' });
  for (const type of ['Text', 'file', 'constructor', '', new Blob(['text'])]) {
    expect(read({ type, label: 'How?' })).toMatchObject({
      values: { type: '', label: 'How?' },
      problems: { type: 'unknown' }
    });
  }
  expect(read({ type: 'choice', label: '\u200b', options: 'One' })).toMatchObject({
    values: { type: 'choice', options: 'One' },
    problems: { label: true, options: 'few' }
  });
});

test('has the same limits as the database', () => {
  const problems = (label: string, options = 'a\nb') =>
    read({ type: 'choice', label, options }).problems;
  expect(problems('🎉'.repeat(200))).toEqual({});
  expect(problems('🎉'.repeat(201))).toEqual({ label: true });
  expect(problems('How?', lines(8))).toEqual({});
  expect(problems('How?', lines(9))).toEqual({ options: 'many' });
  expect(problems('How?', `${'🎉'.repeat(80)}\nb`)).toEqual({});
  expect(problems('How?', `${'🎉'.repeat(81)}\nb`)).toEqual({ options: 'long' });
  expect(problems('How?', 'a\n a ')).toEqual({ options: 'double' });
  const { values } = read({ type: 'choice', label: 'x'.repeat(5_000), options: 'x'.repeat(5_000) });
  expect([values.label.length, values.options.length]).toEqual([400, 1296]);
});

test('a question comes back to the form', () => {
  const question: Question = {
    ...{ id: '1', type: 'choice', label: 'What?', options: ['Cake', 'Salad'], required: true }
  };
  const { type, label, options, required } = questionValues(question);
  expect(read({ type, label, options, required: required ? 'yes' : 'no' }).input).toEqual({
    ...{ type: 'choice', label: 'What?', options: ['Cake', 'Salad'], required: true }
  });
  expect(questionValues({ ...question, type: 'diet', options: null }).label).toBe('');
});

test('reads the checkbox as the page sends it', () => {
  const required = (...sent: string[]) => {
    const form = new FormData();
    form.set('type', 'text');
    form.set('label', 'How?');
    for (const value of sent) form.append('required', value);
    return readQuestion(form, 'de-CH').input?.required;
  };
  expect(required('no', 'yes')).toBe(true);
  expect(required('no')).toBe(false);
  expect(required()).toBe(false);
});
