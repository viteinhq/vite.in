import { toLocal } from '#lib/event-time.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Locale } from '#lib/paraglide/runtime.js';
import { householdLabel } from '#lib/expected-text.ts';
import { answerText, questionLabel } from '#lib/question-text.ts';
import type { Question } from '#lib/question.ts';
import { RESPONSE_LABELS } from '#lib/response.ts';
import { BYTE_ORDER_MARK, csvRows } from './csv.ts';
import type { ListedGuest } from './db/guests.ts';

/** Fills up a list of names, because not everybody has one. */
const withNames = (names: string[], count: number) =>
  Array.from({ length: count }, (_, index) => names[index] ?? '');

interface Options {
  questions: Question[];
  locale: Locale;
  timeZone: string;
  /** Only then, there is a column for the household of each response. */
  hasList: boolean;
}
const separatorOf = (locale: Locale) => (locale === 'de-CH' ? ';' : ',');

/** The beginning of the file: what stands in each column. */
export function fileHeading({ questions, locale, hasList }: Options): string {
  const heading = [
    ...[m.export_number(), m.export_name(), m.export_companion_of(), m.export_age()],
    ...[m.export_status(), m.export_late(), m.export_unconfirmed(), m.export_added()],
    ...[m.export_time(), m.export_note()],
    ...questions.map(questionLabel),
    ...(hasList ? [m.export_household()] : [])
  ];
  return BYTE_ORDER_MARK + csvRows([heading], separatorOf(locale));
}

/**
 * One row for each person. Those who come along follow whoever has responded for them, with the same
 * number. Note and answers stand once, in the row of the response. The household stands in each row,
 * like everything that is the same for all of them.
 */
export function fileRows(
  guests: (ListedGuest & { number: number })[],
  { questions, locale, timeZone, hasList }: Options
): string {
  const yesOrEmpty = (value: boolean) => (value ? m.response_yes() : '');
  const age = (isChild: boolean) => (isChild ? m.guest_child() : m.guest_adult());
  const rows = guests.flatMap((guest) => {
    const { date, time } = toLocal(guest.decidedAt, timeZone);
    const row = (name: string, isChild: boolean, companionOf: string) => [
      ...[String(guest.number), name, companionOf, age(isChild), RESPONSE_LABELS[guest.status]()],
      ...[yesOrEmpty(guest.late), yesOrEmpty(guest.unconfirmed), yesOrEmpty(guest.addedByHost)],
      `${date} ${time}`
    ];
    const household = hasList ? [householdLabel(guest.household)] : [];
    const nothing = ['', ...questions.map(() => ''), ...household];
    const answers = questions.map((question) => {
      const value = guest.answers[question.id];
      return value === undefined ? '' : answerText(question, value);
    });
    const { companionAdults, companionChildren, adultNames, childNames } = guest;
    return [
      [...row(guest.guestName, guest.isChild, ''), guest.note ?? '', ...answers, ...household],
      ...withNames(adultNames, companionAdults).map((name) => [
        ...[...row(name, false, guest.guestName), ...nothing]
      ]),
      ...withNames(childNames, companionChildren).map((name) => [
        ...[...row(name, true, guest.guestName), ...nothing]
      ])
    ];
  });
  return csvRows(rows, separatorOf(locale));
}
