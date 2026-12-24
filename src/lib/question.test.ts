import { expect, test } from 'vitest';
import {
  answerField,
  answerText,
  checkAnswers,
  isQuestionType,
  questionLabel,
  questionOfField,
  type Question
} from './question.ts';

const id = (digit: number) => `00000000-0000-4000-8000-00000000000${digit}`;
const question = (digit: number, values: Partial<Question>): Question => ({
  ...{ id: id(digit), label: 'Question', type: 'text', options: null, required: false },
  ...values
});
const ALL = [
  question(1, { required: true }),
  question(2, { type: 'choice', options: ['Cake', 'Salad'], required: true }),
  question(3, { type: 'yes_no', required: true }),
  question(4, { type: 'diet' })
];
const sent = { [id(1)]: 'By train', [id(2)]: 'Salad', [id(3)]: 'no', [id(4)]: 'Nuts' };

test('takes the answers to all types of questions', () => {
  for (const status of ['yes', 'maybe']) {
    expect(checkAnswers(ALL, sent, status)).toEqual({ answers: sent, problems: {} });
  }
});

test('needs an answer only from guests who come', () => {
  const missing = { [id(1)]: 'missing', [id(2)]: 'missing', [id(3)]: 'missing' };
  expect(checkAnswers(ALL, {}, 'yes')).toEqual({ answers: {}, problems: missing });
  const invisible = { [id(1)]: ' \u200b', [id(2)]: '', [id(3)]: '\n' };
  expect(checkAnswers(ALL, invisible, 'yes')).toEqual({ answers: {}, problems: missing });
  for (const status of ['maybe', 'no', undefined]) {
    expect(checkAnswers(ALL, {}, status)).toEqual({ answers: {}, problems: {} });
  }
});

test('ignores every answer of a guest who does not come', () => {
  const wrong = { ...sent, [id(2)]: 'Wine', [id(1)]: 'x'.repeat(501) };
  expect(checkAnswers(ALL, wrong, 'no')).toEqual({ answers: {}, problems: {} });
});

test('knows only the options of the question, and 500 characters', () => {
  const check = (values: Record<string, string>) =>
    checkAnswers(ALL, { ...sent, ...values }, 'maybe').problems;
  for (const value of ['Wine', 'cake', 'Cake\nSalad', '0', 'constructor']) {
    expect(check({ [id(2)]: value })).toEqual({ [id(2)]: 'unknown' });
  }
  for (const value of ['Ja', 'YES', 'true']) {
    expect(check({ [id(3)]: value })).toEqual({ [id(3)]: 'unknown' });
  }
  expect(check({ [id(1)]: '🎉'.repeat(500), [id(4)]: '🎉'.repeat(500) })).toEqual({});
  expect(check({ [id(1)]: '🎉'.repeat(501), [id(4)]: 'x'.repeat(501) })).toEqual({
    [id(1)]: 'long',
    [id(4)]: 'long'
  });
});

test('leaves out answers to questions that do not exist', () => {
  const { answers, problems } = checkAnswers(ALL, { ...sent, [id(9)]: 'Old' }, 'yes');
  expect(answers).toEqual(sent);
  expect(problems).toEqual({});
});

test('a field belongs to a question only with a whole ID', () => {
  expect(questionOfField(answerField(id(1)))).toBe(id(1));
  for (const name of ['question_', 'question_1', id(1), `x${answerField(id(1))}`]) {
    expect(questionOfField(name)).toBeUndefined();
  }
});

test('only four types exist', () => {
  for (const type of ['text', 'choice', 'yes_no', 'diet']) expect(isQuestionType(type)).toBe(true);
  for (const type of ['', 'Text', 'constructor', '__proto__', null, undefined]) {
    expect(isQuestionType(type)).toBe(false);
  }
});

test('texts are in the language of the reader', () => {
  expect(answerText({ type: 'yes_no', options: null }, 'yes')).toBe('Yes');
  expect(answerText({ type: 'choice', options: ['yes'] }, 'yes')).toBe('yes');
  expect(answerText({ type: 'text', options: null }, 'no')).toBe('no');
  expect(questionLabel({ type: 'diet', label: 'Stored' })).toBe('Allergies and dietary wishes');
  expect(questionLabel({ type: 'text', label: 'Stored' })).toBe('Stored');
});
