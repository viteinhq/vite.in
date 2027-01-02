import type { StoredPerson } from '#lib/expected.ts';
import type { PersonOption } from '#lib/household-form.ts';
import type { Question } from '#lib/question.ts';
import type { ResponseStatus } from '#lib/response-rules.ts';
import type { ResponseProblems, ResponseValues } from '#lib/response.ts';
import type { ResponseInput } from './db/responses.ts';
import { readResponse, responseValues } from './response-form.ts';
import { digest } from './response-state.ts';

// How a household responds over its personal link. Its form says who of the list comes, and the
// names follow from the list. Nothing here asks the database, so that a page and the code that
// stores the response come to the same result.

/** Somebody in a response, and who that is on the list. Companions may have no name. */
export interface Member {
  name: string | null;
  isChild: boolean;
  inviteeId: string | null;
}
/** A household as it stands on the list, and who is in its response. The guest comes first. */
export interface Group {
  people: StoredPerson[];
  stored?: { status: ResponseStatus; members: Member[] };
}

/** What the form of a household says. */
export type HouseholdInput = Omit<ResponseInput, 'guestName' | 'isChild'> & {
  /** The values of the people who come. */
  chosen: string[];
  /** Whom the form has shown, see `stateOfPeople`. */
  peopleState: string;
};

/** Those in the response who are not, or no longer, on the list. They stay until somebody removes them. */
const extrasOf = ({ people, stored }: Group): Member[] =>
  stored && stored.status !== 'no'
    ? stored.members.filter(({ inviteeId }) => !people.some(({ id }) => id === inviteeId))
    : [];

/** Two without a name are the same, so only their number counts. */
const valueOfExtra = ({ name, isChild }: Member) => `x${digest([name, isChild])}`;

/**
 * Whether the form is about one person, as with the open link. Not when somebody else has responded
 * who is no longer on the list. Then the form shows both.
 */
export const isAlone = ({ people, stored }: Group): boolean =>
  people.length === 1 &&
  (!stored || stored.status === 'no' || stored.members[0]?.inviteeId === people[0]?.id);

/** Everybody whom the form offers, in the order of the list. */
export function personOptions(group: Group): PersonOption[] {
  const { people, stored } = group;
  const comes = (id: string) =>
    stored !== undefined &&
    stored.status !== 'no' &&
    stored.members.some(({ inviteeId }) => inviteeId === id);
  return [
    ...people.map(({ id, name, isChild }) => ({ value: id, name, isChild, checked: comes(id) })),
    ...extrasOf(group).map((it) => ({
      ...{ value: valueOfExtra(it), name: it.name, isChild: it.isChild, checked: true }
    }))
  ];
}

interface Composed {
  input: ResponseInput;
  /** Those of them who stand on the list. */
  known: Member[];
}

/**
 * Turns the form of a household into a response. The first adult who comes gives it the name, or the
 * first child. When nobody comes, it is the first person of the list.
 *
 * `nobody` when it names nobody who comes, `crowded` with people beyond the list, `gone` when
 * somebody who was in the response no longer is, and `foreign` when it names somebody who does not
 * belong to this household.
 */
export function composeResponse(
  group: Group,
  sent: HouseholdInput
): Composed | 'nobody' | 'crowded' | 'gone' | 'foreign' {
  const { people } = group;
  const { chosen, status, note, answers } = sent;
  const { companionAdults, companionChildren, adultNames, childNames } = sent;
  const rest = {
    ...{ status, note, answers },
    ...{ companionAdults, companionChildren, adultNames, childNames }
  };
  const first = people[0];
  if (!first) return 'foreign';
  const listed: Member[] = people.map(({ id, name, isChild }) => ({
    name,
    isChild,
    inviteeId: id
  }));
  const extras = extrasOf(group);
  /** How often the form names each of the others. */
  const wanted = new Map<string, number>();
  for (const value of chosen) {
    if (people.some(({ id }) => id === value)) continue;
    if (!/^x[\w-]{22}$/.test(value)) return 'foreign';
    wanted.set(value, (wanted.get(value) ?? 0) + 1);
  }
  const keptExtras = extras.filter((it) => {
    const value = valueOfExtra(it);
    const left = wanted.get(value) ?? 0;
    wanted.set(value, left - 1);
    return left > 0;
  });
  if ([...wanted.values()].some((left) => left > 0)) return 'gone';
  const respondAs = (guest: StoredPerson) => ({ guestName: guest.name, isChild: guest.isChild });

  if (isAlone(group)) {
    const others = (group.stored?.members ?? []).filter(({ inviteeId }) => inviteeId !== first.id);
    return {
      input: { ...rest, ...respondAs(first) },
      known: [...listed, ...others].filter(isListed)
    };
  }
  if (rest.companionAdults + rest.companionChildren > 0) return 'crowded';
  if (rest.status === 'no') {
    return { input: { ...rest, ...respondAs(first) }, known: listed.slice(0, 1) };
  }
  const coming = [...listed.filter((it) => chosen.includes(it.inviteeId ?? '')), ...keptExtras];
  const named = coming.filter(({ name }) => name !== null);
  const guest = named.find(({ isChild }) => !isChild) ?? named[0];
  if (!guest) return 'nobody';
  const others = coming.filter((it) => it !== guest);
  const of = (isChild: boolean) => others.filter((it) => it.isChild === isChild);
  const namesOf = (isChild: boolean) => of(isChild).flatMap(({ name }) => name ?? []);
  const input: ResponseInput = {
    ...{ ...rest, guestName: guest.name ?? '', isChild: guest.isChild },
    ...{ companionAdults: of(false).length, companionChildren: of(true).length },
    ...{ adultNames: namesOf(false), childNames: namesOf(true) }
  };
  return { input, known: coming.filter(isListed) };
}

const isListed = ({ inviteeId }: Member) => inviteeId !== null;

/**
 * Finds out for a response that is written anew who in it stands on the list. Whoever keeps name and
 * age stays the same person. So does the guest who has only corrected the own name.
 */
export function linkPeople(input: ResponseInput, known: Member[], guest?: Member) {
  const left = [...known.filter(isListed)];
  const take = (name: string | null, isChild: boolean): string | null => {
    const index = left.findIndex((it) => it.name === name && it.isChild === isChild);
    return index < 0 ? null : (left.splice(index, 1)[0]?.inviteeId ?? null);
  };
  const own = take(input.guestName, input.isChild);
  const rows = (count: number, names: string[], isChild: boolean) =>
    Array.from({ length: count }, (_, index) => {
      const name = names[index] ?? null;
      return { name, isChild, inviteeId: take(name, isChild) };
    });
  const companions = [
    ...rows(input.companionAdults, input.adultNames, false),
    ...rows(input.companionChildren, input.childNames, true)
  ];
  const isFree = left.some((it) => it.inviteeId === guest?.inviteeId);
  return { inviteeId: own ?? (isFree ? (guest?.inviteeId ?? null) : null), companions };
}

/** At most as many as a form can have fields, and no longer than a value of the app. */
const MAX_VALUE = 40;

/** Reads the form of a household. `group` only serves to name all problems at once. */
export function readHouseholdResponse(
  form: FormData,
  questions: Question[],
  group: Group
): {
  sent?: Omit<HouseholdInput, 'peopleState'>;
  values: ResponseValues;
  problems: ResponseProblems;
} {
  const own = new FormData();
  for (const [name, value] of form) if (name !== 'name' && name !== 'age') own.append(name, value);
  // The names come from the list. This one only has to be valid.
  own.set('name', '-');
  const { input, values, problems } = readResponse(own, questions);
  const chosen = form
    .getAll('person')
    .filter((value) => typeof value === 'string')
    .map((value) => value.slice(0, MAX_VALUE));
  const { status } = values;
  const isMissing = status !== undefined && status !== 'no' && !isAlone(group) && !chosen.length;
  if (isMissing) problems.people = 'missing';
  const shown = { ...values, name: '', people: chosen };
  if (!input || isMissing) return { values: shown, problems };
  const { note, answers, companionAdults, companionChildren, adultNames, childNames } = input;
  const sent = {
    ...{ chosen, status: input.status, note, answers },
    ...{ companionAdults, companionChildren, adultNames, childNames }
  };
  return { sent, values: shown, problems };
}

/** What the form shows for the response of a household. */
export const householdValues = (response: ResponseInput, group: Group): ResponseValues => ({
  ...responseValues(response),
  // Companions have fields of their own only when the household is one person.
  ...(!isAlone(group) && {
    ...{ companionAdults: '0', companionChildren: '0', adultNames: '', childNames: '' }
  }),
  people: personOptions(group).flatMap(({ value, checked }) => (checked ? [value] : []))
});
