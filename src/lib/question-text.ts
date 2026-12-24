import { m } from './paraglide/messages.js';
import { answerValues, type Question, type QuestionType } from './question.ts';

/** The names of the types, for the host. */
export const QUESTION_LABELS: Record<QuestionType, () => string> = {
  text: m.question_type_text,
  choice: m.question_type_choice,
  yes_no: m.question_type_yes_no,
  diet: m.question_type_diet
};

/** The prepared question has a fixed text, in the language of the reader. */
export const questionLabel = ({ type, label }: Pick<Question, 'type' | 'label'>) =>
  type === 'diet' ? m.question_diet() : label;

const labelOf = (type: QuestionType, value: string) => {
  if (type !== 'yes_no') return value;
  return value === 'yes' ? m.response_yes() : m.response_no();
};

/** The possible answers, with the text for the reader. Undefined when a guest writes the answer. */
export const answerOptions = (question: Pick<Question, 'type' | 'options'>) =>
  answerValues(question)?.map((value) => ({ value, label: labelOf(question.type, value) }));

/** An answer as text for a reader. */
export const answerText = ({ type }: Pick<Question, 'type'>, value: string) => labelOf(type, value);
