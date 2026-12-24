import { expect, test } from 'vitest';
import { countPeople } from '#lib/response.ts';

const response = (
  status: 'yes' | 'maybe' | 'no',
  isChild = false,
  companionAdults = 0,
  companionChildren = 0
) => ({ status, isChild, companionAdults, companionChildren });

test('counts nobody without responses', () => {
  const nobody = { adults: 0, children: 0 };
  expect(countPeople([])).toEqual({ yes: nobody, maybe: nobody, no: 0 });
});

test('counts guests and companions, adults and children, yes and maybe', () => {
  expect(
    countPeople([
      response('yes'),
      response('yes', true),
      response('yes', false, 1, 2),
      response('maybe', true, 2, 0),
      response('maybe', false, 0, 1),
      response('no'),
      response('no', true)
    ])
  ).toEqual({
    yes: { adults: 3, children: 3 },
    maybe: { adults: 3, children: 2 },
    no: 2
  });
});
