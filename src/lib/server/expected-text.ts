import {
  MAX_EXPECTED,
  MAX_HOUSEHOLDS,
  MAX_LIST,
  MAX_NAME,
  MAX_PEOPLE,
  type LineProblem,
  type ListSize,
  type NameProblem,
  type Person
} from '#lib/expected.ts';
import { characters, cut, isVisible } from '#lib/form-text.ts';
import type { Locale } from '#lib/paraglide/runtime.js';

// The list of expected guests as a text: one household in each line, people separated by a plus
// sign, and a mark behind the name of a child. Every name goes through `readPerson`, wherever it is
// entered. So each list that is stored can be written as a text, and reading that gives the same
// list again.

const SEPARATOR = '+';
/** Part of the format, so both are understood everywhere. */
const CHILD_MARKS: Record<Locale, string> = { 'de-CH': '(Kind)', 'en-GB': '(child)' };
const MARKS = Object.values(CHILD_MARKS).map((mark) => mark.toLowerCase());

/** All that programs write between two lines. Word processors and Unicode have signs of their own. */
const LINE_BREAK = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/g;
/** What surrounds a name without being a part of it: spaces, and signs that show nothing. */
const EDGE = /[\s\u00AD\u061C\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;
/**
 * Dashes, stars, dots, boxes, ticks and the sign that Word uses, and the boxes of Markdown. Numbers
 * are not among them, because they may belong to a name.
 */
const BULLET = /(?:[-*•·∙‣⁃◦●○■□▪▫◆◇▶►▸‐‑‒–—―−∗＊✱★☆☐☑☒✓✔◻◼◽◾⬛⬜\uF0B7]|\[[ \u00A0xX]\])/y;
/** Where the bullet ends that begins here. Undefined when there is none. */
function afterBullet(text: string, at: number): number | undefined {
  BULLET.lastIndex = at;
  return BULLET.test(text) ? BULLET.lastIndex : undefined;
}
/** Chats turn some of these signs into pictures, or back into text. */
const VARIATION = /[\uFE0E\uFE0F]/;

// By hand and not with one expression, because that takes very long for a text full of spaces.
function afterEdge(text: string, from: number): number {
  let at = from;
  while (at < text.length && EDGE.test(text.charAt(at))) at++;
  return at;
}
function trimEdges(text: string): string {
  const start = afterEdge(text, 0);
  let end = text.length;
  while (end > start && EDGE.test(text.charAt(end - 1))) end--;
  return text.slice(start, end);
}

const startsWithBullet = (text: string) => afterBullet(text, 0) !== undefined;

function withoutBullets(text: string): string {
  let at = afterEdge(text, 0);
  for (;;) {
    const end = afterBullet(text, at);
    if (end === undefined) return text.slice(at);
    at = afterEdge(text, VARIATION.test(text.charAt(end)) ? end + 1 : end);
  }
}

/** Removes the mark of a child, however often it stands there. */
function withoutMark(text: string): Person {
  let name = trimEdges(text);
  let isChild = false;
  for (;;) {
    const rest = name;
    const mark = MARKS.find((it) => rest.slice(-it.length).toLowerCase() === it);
    if (!mark) return { name, isChild };
    isChild = true;
    name = trimEdges(name.slice(0, -mark.length));
  }
}

/** One line without signs that Postgres cannot store or nobody can see. A tab separates words. */
const cleanLine = (text: string) =>
  text
    .replace(LINE_BREAK, ' ')
    .replaceAll('\t', ' ')
    .replace(/\p{Cc}/gu, '');

/**
 * Reads the name of one person, with the mark of a child behind it. What is left is exactly what is
 * stored, and reading it once more changes nothing.
 */
export function readPerson(text: string): Person & { problem?: NameProblem } {
  const person = withoutMark(cleanLine(text));
  const problem = problemOf(person.name);
  return problem ? { ...person, problem } : person;
}

function problemOf(name: string): NameProblem | undefined {
  if (!isVisible(name)) return 'missing';
  if (name.includes(SEPARATOR)) return 'plus';
  if (startsWithBullet(name)) return 'bullet';
  return characters(name) > MAX_NAME ? 'long' : undefined;
}

export interface ReadHousehold {
  /** Counted from 1. */
  line: number;
  people: Person[];
}
export interface LineWithProblem {
  line: number;
  problem: LineProblem;
  /** How the line begins, so that the host finds it. */
  start: string;
}
export interface ReadList {
  /** What the field shows afterwards. The numbers of the lines are about this. */
  text: string;
  /** The text has more characters than the longest list, so nothing of it is read. */
  isLong: boolean;
  households: ReadHousehold[];
  problems: LineWithProblem[];
}

const START_LENGTH = 40;
const startOf = (line: string) =>
  characters(line) > START_LENGTH ? `${cut(line, START_LENGTH)}…` : line;

function readHousehold(line: string): Person[] | LineProblem {
  const parts = line.split(SEPARATOR);
  if (parts.length > MAX_PEOPLE) return 'people';
  const people: Person[] = [];
  for (const part of parts) {
    const { problem, ...person } = readPerson(part);
    if (problem) return problem;
    people.push(person);
  }
  return people;
}

/** Reads a whole list. Lines without anything to read do not count, nor do bullets before them. */
export function readList(value: string): ReadList {
  const lines = value.replace(LINE_BREAK, '\n').replace(/(?![\n\t])\p{Cc}/gu, '');
  // Without the empty lines around it. Browsers would leave out the first one anyway.
  const text = lines
    .split('\n')
    .slice(lines.split('\n').findIndex((line) => line.trim() !== ''))
    .join('\n')
    .trimEnd();
  const result: ReadList = { text, isLong: false, households: [], problems: [] };
  if (characters(text) > MAX_LIST) {
    return { ...result, text: cut(text, 2 * MAX_LIST), isLong: true };
  }
  for (const [index, raw] of text.split('\n').entries()) {
    const line = trimEdges(withoutBullets(cleanLine(raw)));
    if (!isVisible(line)) continue;
    const read = readHousehold(line);
    if (typeof read === 'string') {
      result.problems.push({ line: index + 1, problem: read, start: startOf(line) });
    } else {
      result.households.push({ line: index + 1, people: read });
    }
  }
  return result;
}

/** The first household that no longer fits on the list. Undefined when there is room for all. */
export function checkRoom(added: ReadHousehold[], stored: ListSize): LineWithProblem | undefined {
  let { households, people } = stored;
  for (const household of added) {
    households++;
    people += household.people.length;
    const problem =
      households > MAX_HOUSEHOLDS ? 'households' : people > MAX_EXPECTED ? 'all' : undefined;
    if (problem) {
      const start = startOf(household.people.map(({ name }) => name).join(` ${SEPARATOR} `));
      return { line: household.line, problem, start };
    }
  }
  return undefined;
}

/** Writes households the way `readList` reads them. */
export function writeList(households: Person[][], locale: Locale): string {
  const lines = households.map((people) =>
    people
      .map(({ name, isChild }) => (isChild ? `${name} ${CHILD_MARKS[locale]}` : name))
      .join(` ${SEPARATOR} `)
  );
  return lines.map((line) => `${line}\n`).join('');
}

const sameName = (name: string) => name.normalize('NFC').trim().toLowerCase();

/** The added names that are also on the list, or several times among themselves. Each once. */
export function repeatedNames(added: string[], stored: string[]): string[] {
  const counts = new Map<string, number>();
  for (const name of [...added, ...stored].map(sameName)) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const repeated = new Map<string, string>();
  for (const name of added) {
    const key = sameName(name);
    if ((counts.get(key) ?? 0) > 1 && !repeated.has(key)) repeated.set(key, name);
  }
  return [...repeated.values()];
}
