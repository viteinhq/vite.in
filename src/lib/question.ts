import { characters, isVisible } from './form-text.ts';
import { isUuid } from './uuid.ts';

// What a host asks and what a guest answers. The database has the same limits. The texts for it are
// in `question-text.ts`, because the code for the database works without a language.

export const MAX_QUESTIONS = 5;
export const MAX_LABEL = 200;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 8;
export const MAX_OPTION = 80;
export const MAX_ANSWER = 500;

/** In the order of the form. */
export const QUESTION_TYPE = ['text', 'choice', 'yes_no', 'diet'] as const;
export type QuestionType = (typeof QUESTION_TYPE)[number];

export const isQuestionType = (value: unknown): value is QuestionType =>
  QUESTION_TYPE.some((type) => type === value);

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

/** The values that a form can send. Undefined when a guest writes the answer. */
export const answerValues = ({ type, options }: Pick<Question, 'type' | 'options'>) =>
  type === 'yes_no' ? ['yes', 'no'] : (options ?? undefined);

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
    const possible = answerValues(question);
    if (possible && !possible.includes(value)) problems[id] = 'unknown';
    else if (characters(value) > MAX_ANSWER) problems[id] = 'long';
  }
  return { answers, problems };
}
