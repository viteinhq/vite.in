import {
  characters,
  cut,
  isReadable,
  isVisible,
  readCheckbox,
  readLine,
  readLines
} from '#lib/form-text.ts';
import { m } from '#lib/paraglide/messages.js';
import {
  isQuestionType,
  MAX_LABEL,
  MAX_OPTION,
  MAX_OPTIONS,
  MIN_OPTIONS,
  type Question,
  type QuestionInput,
  type QuestionProblems,
  type QuestionValues
} from '#lib/question.ts';
import type { Locale } from '#lib/paraglide/runtime.js';

interface Result {
  /** Missing when there are problems. */
  input?: QuestionInput;
  values: QuestionValues;
  problems: QuestionProblems;
}

function optionsProblem(options: string[]): QuestionProblems['options'] {
  if (options.length < MIN_OPTIONS) return 'few';
  if (options.length > MAX_OPTIONS) return 'many';
  if (options.some((option) => characters(option) > MAX_OPTION)) return 'long';
  return new Set(options).size < options.length ? 'double' : undefined;
}

/**
 * Reads a question. Never throws, whatever the form contains. Fields that do not belong to the type
 * have no effect, because the form shows them all in browsers that cannot hide them. `locale` is the
 * language of the event, for the text of the prepared question.
 */
export function readQuestion(form: FormData, locale: Locale): Result {
  const type = form.get('type');
  const label = readLine(form, 'label');
  const lines = readLines(form, 'options');
  // A question about diets is never required, whatever the form says.
  const required = type !== 'diet' && readCheckbox(form, 'required') === true;
  const values: QuestionValues = {
    type: isQuestionType(type) ? type : '',
    label: cut(label, 2 * MAX_LABEL),
    options: cut(lines, 2 * MAX_OPTIONS * (MAX_OPTION + 1)),
    required
  };
  if (!isQuestionType(type)) return { values, problems: { type: 'unknown' } };
  if (type === 'diet') {
    const input = { type, label: m.question_diet({}, { locale }), options: null, required };
    return { input, values, problems: {} };
  }

  const problems: QuestionProblems = {};
  if (!isReadable(label, MAX_LABEL)) problems.label = true;
  const options =
    type === 'choice'
      ? lines
          .split('\n')
          .map((line) => line.replace(/\p{Cc}/gu, '').trim())
          .filter(isVisible)
      : null;
  const problem = options && optionsProblem(options);
  if (problem) problems.options = problem;
  if (Object.keys(problems).length > 0) return { values, problems };
  return { input: { type, label, options, required }, values, problems };
}

/** What the form shows for a question that exists. */
export const questionValues = ({ type, label, options, required }: Question): QuestionValues => ({
  ...{ type, required },
  label: type === 'diet' ? '' : label,
  options: options?.join('\n') ?? ''
});
