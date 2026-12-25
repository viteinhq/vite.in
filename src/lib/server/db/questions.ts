import { createHash } from 'node:crypto';
import { and, asc, eq, ne } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { MAX_QUESTIONS, type Question, type QuestionInput } from '#lib/question.ts';
import { isPublicId, updateEvent, visibleToGuests, type Event } from './events.ts';
import { lockHosted } from './host-links.ts';
import { answer, event, question, response } from './schema.ts';

const fields = {
  id: question.id,
  label: question.label,
  type: question.type,
  options: question.options,
  required: question.required
};

/** The questions of an event in their order. */
export function listQuestions(db: NodePgDatabase, eventId: string): Promise<Question[]> {
  return db
    .select(fields)
    .from(question)
    .where(eq(question.eventId, eventId))
    .orderBy(asc(question.position));
}

/** The same for guests. Empty when they cannot open the event. */
export async function findQuestions(db: NodePgDatabase, publicId: string): Promise<Question[]> {
  if (!isPublicId(publicId)) return [];
  return db
    .select(fields)
    .from(question)
    .innerJoin(event, eq(event.id, question.eventId))
    .where(and(eq(event.publicId, publicId), visibleToGuests))
    .orderBy(asc(question.position));
}

export const countQuestions = (db: NodePgDatabase, eventId: string) =>
  db.$count(question, eq(question.eventId, eventId));

export const countAnswers = (db: NodePgDatabase, questionId: string) =>
  db.$count(answer, eq(answer.questionId, questionId));

interface Locked {
  tx: NodePgDatabase;
  eventId: string;
  questions: Question[];
}

/**
 * Changes the questions of an event, as long as its host can edit it. While this runs, no response
 * is stored, and no other host changes anything. A draft gets more time, as with every change.
 * `closed` when the event can no longer be changed, undefined without the right to it.
 */
async function change<Result extends string>(
  db: NodePgDatabase,
  { publicId, token, retentionDays }: Right,
  act: (locked: Locked) => Promise<Result | 'changed'>
): Promise<Exclude<Result, 'changed'> | 'closed' | Event | undefined> {
  if (!isPublicId(publicId)) return undefined;
  return db.transaction(async (tx) => {
    const found = await lockHosted(tx, token, publicId);
    if (!found) return undefined;
    if (!found.editable) return 'closed';
    const eventId = found.event.id;
    const result = await act({ tx, eventId, questions: await listQuestions(tx, eventId) });
    if (result !== 'changed') return result as Exclude<Result, 'changed'>;
    return updateEvent(tx, eventId, {}, retentionDays);
  });
}

/** What a host has to show for a change. */
export interface Right {
  publicId: string;
  token: string;
  retentionDays: number;
}

/** Numbers the questions in the given order, starting with 1. */
async function number(tx: NodePgDatabase, ids: string[]) {
  for (const [index, id] of ids.entries()) {
    const position = index + 1;
    await tx
      .update(question)
      .set({ position })
      .where(and(eq(question.id, id), ne(question.position, position)));
  }
}

const hasSameMeaning = (a: QuestionInput, b: QuestionInput) =>
  a.type === b.type &&
  a.label === b.label &&
  JSON.stringify(a.options) === JSON.stringify(b.options);

/** The part of an ID that comes from the form. */
const formOf = (id: string) => id.slice(0, 24);

/** An ID that belongs to the form and to its content. So the same form twice has the same one. */
function idFor(id: string, eventId: string, { type, label, options }: QuestionInput): string {
  const content = JSON.stringify([eventId, type, label, options]);
  return formOf(id) + createHash('sha256').update(content).digest('hex').slice(0, 12);
}

/**
 * Adds a question, or puts it in the place of the one that it replaces. The form has an ID of its
 * own, so that sending it twice adds nothing twice.
 *
 * A question with another text, type or option is another question with another ID. So no answer
 * from a form that was opened before ever belongs to a text that its guest has not seen.
 *
 * `answered` when somebody has already responded to the event, `gone` when the question to replace
 * no longer exists, `full` when there is no room, `double` for a second question about diets.
 */
export function saveQuestion(
  db: NodePgDatabase,
  right: Right,
  { id, replaces, input }: { id: string; replaces?: string; input: QuestionInput }
) {
  return change(db, right, async ({ tx, eventId, questions }) => {
    const next = idFor(id, eventId, input);
    // After going back, the same form can also change what it has stored before.
    const sent = questions.find((it) => formOf(it.id) === formOf(id));
    if (sent?.id === next && sent.required === input.required) return 'same';
    const old = sent ?? questions.find((it) => it.id === replaces);
    if (replaces !== undefined && !old) return 'gone';
    if (old && (await tx.$count(response, eq(response.eventId, eventId))) > 0) return 'answered';
    if (!old && questions.length >= MAX_QUESTIONS) return 'full';
    if (input.type === 'diet' && questions.some((it) => it.type === 'diet' && it !== old)) {
      return 'double';
    }
    const { label, type, options, required } = input;
    if (old && hasSameMeaning(old, input)) {
      await tx.update(question).set({ required }).where(eq(question.id, old.id));
      return 'changed';
    }
    const place = old ? questions.indexOf(old) : questions.length;
    if (old) await tx.delete(question).where(eq(question.id, old.id));
    await tx.insert(question).values({
      ...{ id: next, eventId, label, type, options, required, position: place + 1 }
    });
    return 'changed';
  });
}

/** Moves a question to a place, counted from 1. Twice changes nothing. */
export function moveQuestion(db: NodePgDatabase, right: Right, id: string, place: number) {
  return change(db, right, async ({ tx, questions }) => {
    const ids = questions.map((it) => it.id);
    const from = ids.indexOf(id);
    if (from === -1) return 'gone';
    const to = Math.min(Math.max(place, 1), ids.length) - 1;
    if (from === to) return 'same';
    ids.splice(to, 0, ...ids.splice(from, 1));
    await number(tx, ids);
    return 'changed';
  });
}

/**
 * Deletes a question with all answers to it. `answered` when there are answers and the host has not
 * been warned about them, `gone` when the question no longer exists.
 */
export function deleteQuestion(db: NodePgDatabase, right: Right, id: string, warned: boolean) {
  return change(db, right, async ({ tx, questions }) => {
    if (!questions.some((it) => it.id === id)) return 'gone';
    if (!warned && (await countAnswers(tx, id)) > 0) return 'answered';
    await tx.delete(question).where(eq(question.id, id));
    await number(
      tx,
      questions.map((it) => it.id).filter((other) => other !== id)
    );
    return 'changed';
  });
}
