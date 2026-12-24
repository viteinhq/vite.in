/** Invented content, as a host would enter it. So it is not translated. */
export const EVENT = {
  title: 'Lena wird 40',
  when: ['Samstag', '12. Juni 2027', '18 Uhr'],
  day: '12',
  initial: 'L',
  place: 'Gemeinschaftsgarten am Fluss, Zürich',
  description:
    'Es gibt Feuer, lange Tische und viel zu viel Kuchen. Bring gute Laune mit und eine Jacke für später.',
  reply: 'yes' as const
};

/** Exactly 120 characters, with one very long word. */
export const LONG_TITLE =
  'Grosses Sommernachtsgartenlichterfest mit Donaudampfschifffahrtsgesellschaftskapitän Lena und der ganzen Nachbarschaft!!';

export const GUESTS = [
  { title: 'Familie Keller', detail: '2 Erwachsene, 2 Kinder', status: 'Ja' },
  { title: 'Amir Hadžić', detail: '1 Person', status: 'Ja' },
  {
    title: 'Maximiliane-Alexandra von Hohenstein-Wolkenbruchsberg und Begleitung',
    detail: '2 Erwachsene',
    status: 'Vielleicht'
  },
  { title: 'Priya Nair', detail: '«Bin leider in den Ferien.»', status: 'Nein' }
];
