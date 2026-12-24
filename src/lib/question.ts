import { characters, isVisible } from './form-text.ts';
import { m } from './paraglide/messages.js';
import { isUuid } from './uuid.ts';

// What a host asks and what a guest answers. The database has the same limits.

export const MAX_QUESTIONS = 5;
export const MAX_LABEL = 200;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 8;
export const MAX_OPTION = 80;
export const MAX_ANSWER = 500;

/** The types in the order of the form, with their names for the host. */
export const QUESTION_TYPES = {
  text: m.question_type_text,
  choice: m.question_type_choice,
  yes_no: m.question_type_yes_no,
  diet: m.question_type_diet
};
export type QuestionType = keyof typeof QUESTION_TYPES;

export const isQuestionType = (value: unknown): value is QuestionType =>
  typeof value === 'string' && Object.hasOwn(QUESTION_TYPES, value);

export interface QuestionInput {
  label: string;
  type: QuestionType;
  /** Only for `choice`. */
  options: string[] | null;
  /** Never for `diet`. Counts for guests who come, not for those who may. */
  required: boolean;
}
export interface Question extends QuestionInput {
  id: string;
}

/** The prepared question has a fixed text, in the language of the reader. */
export const questionLabel = ({ type, label }: Pick<Question, 'type' | 'label'>) =>
  type === 'diet' ? m.question_diet() : label;

/** What the form of a question contains, also when it cannot be accepted. */
export interface QuestionValues {
  type: string;
  label: string;
  /** One in each line. */
  options: string;
  required: boolean;
}
export interface QuestionProblems {
  type?: 'unknown' | 'double';
  label?: true;
  options?: 'few' | 'many' | 'long' | 'double';
}

const FIELD = 'question_';
/** The name of the field for the answer to a question. */
export const answerField = (id: string) => `${FIELD}${id}`;
/** The question of a field. Undefined for every other field. */
export const questionOfField = (name: string) => {
  const id = name.startsWith(FIELD) ? name.slice(FIELD.length) : undefined;
  return isUuid(id) ? id : undefined;
};

/** Texts by the ID of their question. */
export type Answers = Record<string, string>;
export type AnswerProblems = Record<string, 'missing' | 'long' | 'unknown'>;

/** The possible answers, with the text for the reader. Undefined when a guest writes the answer. */
export function answerOptions({ type, options }: Pick<Question, 'type' | 'options'>) {
  if (type === 'yes_no') {
    return [
      { value: 'yes', label: m.response_yes() },
      { value: 'no', label: m.response_no() }
    ];
  }
  return type === 'choice' ? options?.map((value) => ({ value, label: value })) : undefined;
}

/** An answer as text for a reader. */
export const answerText = (question: Pick<Question, 'type' | 'options'>, value: string) =>
  answerOptions(question)?.find((option) => option.value === value)?.label ?? value;

/**
 * Compares what a guest has sent with the questions that exist now. Leaves out what is empty, and
 * what belongs to a question that no longer exists.
 */
export function checkAnswers(
  questions: Question[],
  sent: Answers,
  status: string | undefined
): { answers: Answers; problems: AnswerProblems } {
  const answers: Answers = {};
  const problems: AnswerProblems = {};
  // Nobody has to say more who does not come.
  if (status === 'no') return { answers, problems };
  for (const question of questions) {
    const { id, required } = question;
    const value = sent[id] ?? '';
    if (!isVisible(value)) {
      if (required && status === 'yes') problems[id] = 'missing';
      continue;
    }
    answers[id] = value;
    const options = answerOptions(question);
    if (options && !options.some((option) => option.value === value)) problems[id] = 'unknown';
    else if (characters(value) > MAX_ANSWER) problems[id] = 'long';
  }
  return { answers, problems };
}
