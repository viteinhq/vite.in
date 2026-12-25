import { toLocal } from '#lib/event-time.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Locale } from '#lib/paraglide/runtime.js';
import { answerText, questionLabel } from '#lib/question-text.ts';
import type { Question } from '#lib/question.ts';
import { RESPONSE_LABELS } from '#lib/response.ts';
import { toCsv } from './csv.ts';
import type { ListedGuest } from './db/guests.ts';

/** Fills up a list of names, because not everybody has one. */
const withNames = (names: string[], count: number) =>
  Array.from({ length: count }, (_, index) => names[index] ?? '');

/**
 * A table with one row for each person. Those who come along follow whoever has responded for them,
 * with the same number. Note and answers stand once, in the row of the response.
 */
export function guestFile(
  guests: ListedGuest[],
  questions: Question[],
  { locale, timeZone }: { locale: Locale; timeZone: string }
): string {
  const yesOrEmpty = (value: boolean) => (value ? m.response_yes() : '');
  const age = (isChild: boolean) => (isChild ? m.guest_child() : m.guest_adult());
  const heading = [
    ...[m.export_number(), m.export_name(), m.export_companion_of(), m.export_age()],
    ...[m.export_status(), m.export_late(), m.export_added(), m.export_time(), m.export_note()],
    ...questions.map(questionLabel)
  ];
  const rows = guests.flatMap((guest, index) => {
    const { date, time } = toLocal(guest.decidedAt, timeZone);
    const row = (name: string, isChild: boolean, companionOf: string) => [
      ...[String(index + 1), name, companionOf, age(isChild), RESPONSE_LABELS[guest.status]()],
      ...[yesOrEmpty(guest.late), yesOrEmpty(guest.addedByHost), `${date} ${time}`]
    ];
    const nothing = ['', ...questions.map(() => '')];
    const answers = questions.map((question) => {
      const value = guest.answers[question.id];
      return value === undefined ? '' : answerText(question, value);
    });
    const { companionAdults, companionChildren, adultNames, childNames } = guest;
    return [
      [...row(guest.guestName, guest.isChild, ''), guest.note ?? '', ...answers],
      ...withNames(adultNames, companionAdults).map((name) => [
        ...[...row(name, false, guest.guestName), ...nothing]
      ]),
      ...withNames(childNames, companionChildren).map((name) => [
        ...[...row(name, true, guest.guestName), ...nothing]
      ])
    ];
  });
  return toCsv([heading, ...rows], locale === 'de-CH' ? ';' : ',');
}
