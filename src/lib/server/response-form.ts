import { RESPONSE_STATUS } from '#lib/response-rules.ts';
import {
  MAX_COMPANIONS,
  MAX_NAME,
  MAX_NOTE,
  parseCount,
  type ResponseProblems,
  type ResponseValues
} from '#lib/response.ts';
import {
  characters,
  cut,
  isReadable,
  isVisible,
  readLine,
  readLines,
  readNumberText
} from '#lib/form-text.ts';
import {
  answerField,
  checkAnswers,
  MAX_ANSWER,
  questionOfField,
  type Answers,
  type Question
} from '#lib/question.ts';
import type { ResponseInput } from './db/responses.ts';

interface Result {
  /** Missing when there are problems. */
  input?: ResponseInput;
  values: ResponseValues;
  problems: ResponseProblems;
}

/** Names with 80 characters, one in each line. */
const MAX_NAMES = MAX_COMPANIONS * (MAX_NAME + 1);

/** Reads one name from each line. Lines without a name do not count. */
const namesOf = (text: string) =>
  text
    .split('\n')
    .map((line) => line.replace(/\p{Cc}/gu, '').trim())
    .filter(isVisible);

const namesProblem = (names: string[], count: number) => {
  if (names.length > count) return 'many';
  return names.some((name) => characters(name) > MAX_NAME) ? 'long' : undefined;
};

/** The answers in a form, by the ID of their question. The first one counts if there are several. */
function readAnswers(form: FormData): Answers {
  const ids = [...form.keys()].map(questionOfField).filter((id) => id !== undefined);
  return Object.fromEntries(ids.map((id) => [id, readLines(form, answerField(id))]));
}

/**
 * Reads the fields of a response. Never throws, whatever the form contains. What depends on the
 * event is checked once more when the response is stored. `questions` only serves to name all
 * problems at once.
 */
export function readResponse(form: FormData, questions: Question[] = []): Result {
  // The guest counts as an adult unless the form says otherwise.
  const age = form.get('age') ?? 'adult';
  const sent = readAnswers(form);
  const values: ResponseValues = {
    name: readLine(form, 'name'),
    age: age === 'adult' || age === 'child' ? age : undefined,
    status: RESPONSE_STATUS.find((status) => status === form.get('status')),
    companionAdults: readNumberText(form, 'companion_adults'),
    companionChildren: readNumberText(form, 'companion_children'),
    adultNames: readLines(form, 'adult_names'),
    childNames: readLines(form, 'child_names'),
    answers: sent,
    note: readLines(form, 'note')
  };
  const { name, status, note } = values;
  // Only the name and the note of a guest who does not come matter.
  const comes = status !== 'no';
  const adults = comes ? parseCount(values.companionAdults) : 0;
  const children = comes ? parseCount(values.companionChildren) : 0;
  const adultNames = comes ? namesOf(values.adultNames) : [];
  const childNames = comes ? namesOf(values.childNames) : [];
  const { problems: answers } = checkAnswers(questions, sent, status);

  const problems: ResponseProblems = {};
  if (!isReadable(name, MAX_NAME)) problems.name = true;
  if (comes && !values.age) problems.age = true;
  if (!status) problems.status = 'missing';
  if (adults === null || children === null || adults + children > MAX_COMPANIONS) {
    problems.companions = true;
  }
  const ofAdults = namesProblem(adultNames, adults ?? MAX_COMPANIONS);
  if (ofAdults) problems.adultNames = ofAdults;
  const ofChildren = namesProblem(childNames, children ?? MAX_COMPANIONS);
  if (ofChildren) problems.childNames = ofChildren;
  if (Object.keys(answers).length > 0) problems.answers = answers;
  if (characters(note) > MAX_NOTE) problems.note = true;

  // Enough to shorten a text that is a little too long.
  const shown: ResponseValues = {
    ...values,
    name: cut(name, 2 * MAX_NAME),
    adultNames: cut(values.adultNames, 2 * MAX_NAMES),
    childNames: cut(values.childNames, 2 * MAX_NAMES),
    answers: Object.fromEntries(
      questions.map(({ id }) => [id, cut(sent[id] ?? '', 2 * MAX_ANSWER)])
    ),
    note: cut(note, 2 * MAX_NOTE)
  };
  if (!status || adults === null || children === null || Object.keys(problems).length > 0) {
    return { values: shown, problems };
  }
  const input = {
    guestName: name,
    isChild: values.age === 'child',
    status,
    note: note || null,
    companionAdults: adults,
    companionChildren: children,
    adultNames,
    childNames,
    answers: comes ? sent : {}
  };
  return { input, values: shown, problems };
}

/** What the form shows for a response that exists. */
export function responseValues(response: ResponseInput): ResponseValues {
  return {
    name: response.guestName,
    age: response.isChild ? 'child' : 'adult',
    status: response.status,
    companionAdults: String(response.companionAdults),
    companionChildren: String(response.companionChildren),
    adultNames: response.adultNames.join('\n'),
    childNames: response.childNames.join('\n'),
    answers: response.answers,
    note: response.note ?? ''
  };
}
