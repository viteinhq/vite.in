import type { PageLoad } from './$types';

/** Rare cases for the browser tests. With `?filled`, the server gives a value to every field. */
export const load: PageLoad = ({ url }) =>
  url.searchParams.has('filled')
    ? {
        text: 'Ada',
        message: 'Bis bald',
        silence: 'no',
        reply: 'maybe' as const,
        adults: 3,
        date: '2027-06-12',
        time: '18:00'
      }
    : {};
