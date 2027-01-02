import { describe, expect, test } from 'vitest';
import {
  composeResponse,
  householdValues,
  isAlone,
  linkPeople,
  personOptions,
  readHouseholdResponse,
  type Group,
  type HouseholdInput,
  type Member
} from './household-response.ts';

const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const ANNA = { id: ID(1), name: 'Anna', isChild: false };
const BEN = { id: ID(2), name: 'Ben', isChild: false };
const MIA = { id: ID(3), name: 'Mia', isChild: true };
const member = (it: typeof ANNA): Member => ({
  ...{ name: it.name, isChild: it.isChild, inviteeId: it.id }
});
const stranger = (name: string | null, isChild = false): Member => ({
  ...{ name, isChild, inviteeId: null }
});
const sent = (values: Partial<HouseholdInput> = {}): HouseholdInput => ({
  ...{ status: 'yes', note: null, answers: {}, chosen: [], peopleState: '' },
  ...{ companionAdults: 0, companionChildren: 0, adultNames: [], childNames: [] },
  ...values
});
const stored = (...members: Member[]): Group['stored'] => ({ status: 'yes', members });
/** Who comes, with the name of the response first. A star marks a child. */
const peopleIn = (group: Group, values: Partial<HouseholdInput>) => {
  const result = composeResponse(group, sent(values));
  if (typeof result === 'string') return result;
  const { input } = result;
  const count = input.companionAdults + input.companionChildren;
  const named = [...input.adultNames, ...input.childNames.map((name) => `${name}*`)];
  expect(named.length).toBeLessThanOrEqual(count);
  return [
    input.guestName + (input.isChild ? '*' : ''),
    ...named,
    ...Array.from({ length: count - named.length }, () => '?')
  ].join(' ');
};

describe('the name of the response', () => {
  const people = [MIA, ANNA, BEN];

  test('is the first adult who comes, or the first child', () => {
    expect(peopleIn({ people }, { chosen: [ID(3), ID(2), ID(1)] })).toBe('Anna Ben Mia*');
    expect(peopleIn({ people }, { chosen: [ID(2), ID(3)] })).toBe('Ben Mia*');
    expect(peopleIn({ people }, { chosen: [ID(3)] })).toBe('Mia*');
  });
  test('is the first person when nobody comes', () => {
    expect(peopleIn({ people }, { status: 'no', chosen: [ID(2)] })).toBe('Mia*');
  });
  test('is the only person, whatever the form says about that', () => {
    expect(peopleIn({ people: [ANNA] }, {})).toBe('Anna');
    expect(peopleIn({ people: [ANNA] }, { companionAdults: 2, adultNames: ['Eva'] })).toBe(
      'Anna Eva ?'
    );
  });
});

describe('a form is refused', () => {
  const people = [ANNA, BEN];
  test('with nobody who comes', () => {
    expect(composeResponse({ people }, sent())).toBe('nobody');
  });
  test('with somebody of another household, also for one person or a no', () => {
    for (const value of [ID(9), 'x', `x${'a'.repeat(21)}`, '']) {
      for (const status of ['yes', 'no'] as const) {
        expect(composeResponse({ people }, sent({ status, chosen: [value] }))).toBe('foreign');
        expect(composeResponse({ people: [ANNA] }, sent({ status, chosen: [value] }))).toBe(
          'foreign'
        );
      }
    }
  });
  test('with somebody who is not in the response any more', () => {
    const value = personOptions({ people, stored: stored(stranger('Eva')) })[2]?.value ?? '';
    expect(composeResponse({ people }, sent({ chosen: [value] }))).toBe('gone');
  });
  test('with companions beyond the list', () => {
    expect(composeResponse({ people }, sent({ chosen: [ID(1)], companionAdults: 1 }))).toBe(
      'crowded'
    );
  });
});

describe('somebody in the response who is not on the list', () => {
  const group: Group = {
    people: [ANNA, BEN],
    stored: stored(
      member(ANNA),
      stranger('Eva'),
      stranger(null),
      stranger(null),
      stranger(null, true)
    )
  };
  const extras = personOptions(group).slice(2);

  test('stays in the form, and is chosen', () => {
    expect(
      personOptions(group).map(({ name, isChild, checked }) => [name, isChild, checked])
    ).toEqual([
      ['Anna', false, true],
      ['Ben', false, false],
      ['Eva', false, true],
      [null, false, true],
      [null, false, true],
      [null, true, true]
    ]);
    expect(householdValues(sentAsInput(), group).people).toEqual([
      ID(1),
      ...extras.map(({ value }) => value)
    ]);
  });
  test('stays in the response as long as the form names them, each on their own', () => {
    const values = extras.map(({ value }) => value);
    expect(peopleIn(group, { chosen: [ID(1), ...values] })).toBe('Anna Eva ? ? ?');
    expect(peopleIn(group, { chosen: [ID(1), ...values.slice(0, 2)] })).toBe('Anna Eva ?');
    expect(peopleIn(group, { chosen: [ID(2)] })).toBe('Ben');
  });
  test('never gives the response a missing name', () => {
    const values = extras.map(({ value }) => value);
    expect(peopleIn(group, { chosen: values.slice(1) })).toBe('nobody');
    expect(peopleIn(group, { chosen: values })).toBe('Eva ? ? ?');
  });
  test('is forgotten once nobody came', () => {
    const declined: Group = {
      people: [ANNA, BEN],
      stored: { status: 'no', members: [stranger('Eva')] }
    };
    expect(personOptions(declined).map(({ checked }) => checked)).toEqual([false, false]);
  });
});

test('the form is about one person, unless somebody else has responded', () => {
  expect(isAlone({ people: [ANNA] })).toBe(true);
  expect(isAlone({ people: [ANNA], stored: stored(member(ANNA), stranger('Eva')) })).toBe(true);
  expect(isAlone({ people: [ANNA], stored: stored(member(BEN), member(ANNA)) })).toBe(false);
  expect(isAlone({ people: [ANNA], stored: { status: 'no', members: [member(BEN)] } })).toBe(true);
  expect(isAlone({ people: [ANNA, BEN] })).toBe(false);
});

test('whoever keeps name and age stays the same person on the list', () => {
  const known = [member(ANNA), member(BEN), member(MIA)];
  const input = sentAsInput();
  expect(
    linkPeople(
      {
        ...input,
        companionAdults: 2,
        companionChildren: 1,
        adultNames: ['Ben'],
        childNames: ['Ben']
      },
      known
    )
  ).toEqual({
    inviteeId: ID(1),
    companions: [member(BEN), stranger(null), stranger('Ben', true)]
  });
  // The guest corrects the own name, and is still the same.
  const other = { ...input, guestName: 'Anna B.' };
  expect(linkPeople(other, known, known[0]).inviteeId).toBe(ID(1));
  expect(linkPeople(other, known).inviteeId).toBe(null);
  // Nobody is two people.
  const swapped = { ...input, guestName: 'Ben', companionAdults: 1, adultNames: ['Anna'] };
  expect(linkPeople(swapped, known, known[0])).toEqual({
    ...{ inviteeId: ID(2), companions: [member(ANNA)] }
  });
});

test('reads who comes, and names everything that is missing at once', () => {
  const form = new FormData();
  form.set('name', 'Somebody else');
  form.set('status', 'yes');
  form.set('note', 'x'.repeat(501));
  const group = { people: [ANNA, BEN] };
  const read = readHouseholdResponse(form, [], group);
  expect(read.sent).toBe(undefined);
  expect(read.problems).toEqual({ people: 'missing', note: true });
  form.set('note', 'Cake');
  form.append('person', ID(1));
  form.append('person', ID(2));
  const { sent, values, problems } = readHouseholdResponse(form, [], group);
  expect(problems).toEqual({});
  expect(values).toMatchObject({ name: '', people: [ID(1), ID(2)] });
  expect(sent).toMatchObject({ status: 'yes', note: 'Cake', chosen: [ID(1), ID(2)] });
  expect(JSON.stringify(sent)).not.toContain('Somebody else');
});

function sentAsInput() {
  const person = { guestName: 'Anna', isChild: false, status: 'yes' as const, note: null };
  const nobody = { companionAdults: 0, companionChildren: 0, adultNames: [], childNames: [] };
  return { ...person, ...nobody, answers: {} };
}
