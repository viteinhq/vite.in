import { describe, expect, test } from 'vitest';
import { groupReminder, reminderText, type Occasion } from './reminder.ts';
import type { Locale } from './paraglide/runtime.js';

// Invented, but as long as a real one.
const TOKEN = 'Ab3_-'.repeat(8) + 'xyz';
type Event = Parameters<typeof reminderText>[1];
const event: Event = {
  ...{ title: 'Sommerfest', startsAt: new Date('2027-06-12T16:00:00Z') },
  ...{ timezone: 'Europe/Zurich', rsvpDate: null, late: false, silenceMeans: 'open' },
  ...{ rescheduledAt: null, reinstatedAt: null }
};
const UNTIL = { rsvpDate: '2027-06-05' };
const MOVED = { rescheduledAt: new Date('2027-05-01T10:00:00Z') };
const BACK = { ...MOVED, reinstatedAt: new Date('2027-05-02T10:00:00Z') };
const WHEN = {
  'de-CH': 'Samstag, 12. Juni 2027, 18:00 Uhr',
  'en-GB': 'Saturday, 12 June 2027, 18:00'
};
const LOCALES: Locale[] = ['de-CH', 'en-GB'];
/** What the text asks for, in both languages: for a household, and in the one for everybody. */
const SITUATIONS: [
  string,
  Occasion,
  Partial<Event>,
  Record<Locale, [alone: string, forAll: string]>
][] = [
  [
    ...(['without a deadline', 'open', {}] as const),
    {
      'de-CH': ['Eine kurze Antwort hilft bei der Planung.', 'Antwort noch offen? Sie hilft'],
      'en-GB': ['A short reply helps with the planning.', 'No reply yet? It helps']
    }
  ],
  [
    ...(['before the deadline', 'open', UNTIL] as const),
    {
      'de-CH': ['Eine kurze Antwort bis 5. Juni hilft', 'offen? Schön wäre sie bis 5. Juni.'],
      'en-GB': ['A short reply by 5 June helps', 'lovely to have it by 5 June.']
    }
  ],
  [
    ...(['after the deadline', 'open', { ...UNTIL, late: true }] as const),
    {
      'de-CH': ['Eine Antwort ist noch möglich', 'Sie ist weiterhin möglich'],
      'en-GB': ['A reply is still possible', 'It is still possible and helps']
    }
  ],
  [
    'after the deadline, when silence is a no',
    ...(['open', { ...UNTIL, late: true, silenceMeans: 'no' }] as const),
    {
      'de-CH': ['Ohne Antwort ist im Moment kein Platz eingeplant.', 'dafür kein Platz eingeplant'],
      'en-GB': ['Without a reply, no place is planned', 'No place is planned for it']
    }
  ],
  [
    ...(['undecided', 'maybe', {}] as const),
    {
      'de-CH': ['Steht schon fest, ob es klappt?', 'Noch unsicher? Sobald es feststeht'],
      'en-GB': ['Is it clear by now', 'Not sure yet?']
    }
  ],
  [
    ...(['with another date', 'unconfirmed', MOVED] as const),
    {
      'de-CH': ['Passt es noch?', 'Der Termin ist neu.'],
      'en-GB': ['Does it still fit?', 'The date is new.']
    }
  ],
  [
    ...(['that takes place after all', 'unconfirmed', BACK] as const),
    {
      'de-CH': ['Klappt es?', 'Das Fest findet doch statt.'],
      'en-GB': ['Does it work out?', 'The event is taking place after all.']
    }
  ]
];

describe('the text to remind somebody', () => {
  test.each(SITUATIONS)('%s', (_, occasion, values, asks) => {
    for (const locale of LOCALES) {
      const given = [{ ...event, ...values }, locale, TOKEN] as const;
      const [alone, forAll] = asks[locale];
      for (const [text, ask] of [
        [reminderText(occasion, ...given), alone],
        [groupReminder([occasion], ...given), forAll]
      ] as const) {
        const [heading = '', when, ...rest] = text.split('\n');
        expect(heading).toContain('Sommerfest');
        expect(when).toBe(WHEN[locale]);
        expect(rest.join('\n')).toContain(ask);
        // The link of the invitation comes next.
        expect(text.endsWith(':')).toBe(true);
      }
    }
  });

  test('is another one in each situation', () => {
    for (const locale of LOCALES) {
      const texts = SITUATIONS.flatMap(([, occasion, values]) => [
        reminderText(occasion, { ...event, ...values }, locale, TOKEN),
        groupReminder([occasion], { ...event, ...values }, locale, TOKEN)
      ]);
      expect(new Set(texts).size).toBe(2 * SITUATIONS.length);
    }
  });

  test('names the day of the deadline only until it is over', () => {
    const of = (values: Partial<Event>) =>
      reminderText('open', { ...event, ...UNTIL, ...values }, 'de-CH', TOKEN);
    expect(of({})).toContain('bis 5. Juni');
    expect(of({ late: true })).not.toContain('5. Juni');
  });

  test('for everybody names the personal link where only that one takes responses', () => {
    for (const [locale, ask] of [
      ['de-CH', 'Bitte antworte über deinen persönlichen Link.'],
      ['en-GB', 'Please respond with your personal link.']
    ] as const) {
      for (const [, occasion, values] of SITUATIONS) {
        const given = [{ ...event, ...values }, locale, TOKEN] as const;
        const plain = groupReminder([occasion], ...given);
        const personal = groupReminder(
          [occasion],
          { ...given[0], openReplies: false },
          locale,
          TOKEN
        );
        // Whoever has responded already has a link for that.
        if (occasion !== 'open') expect(personal).toBe(plain);
        else {
          expect(plain).not.toContain(ask);
          const added = personal.split('\n').filter((line) => !plain.split('\n').includes(line));
          expect(added).toHaveLength(1);
          expect(added[0]).toMatch(new RegExp(`. ${ask}$`));
        }
      }
    }
  });

  test('for everybody says in one text what is still missing', () => {
    const text = groupReminder(
      ...([['open', 'maybe', 'unconfirmed'], { ...event, ...UNTIL, ...MOVED }] as const),
      ...(['de-CH', TOKEN] as const)
    );
    // A date to confirm comes with its time zone.
    expect(text).toBe(
      [
        ...['Kleine Erinnerung an alle: Sommerfest', WHEN['de-CH'], 'Ortszeit Europe/Zurich'],
        'Antwort noch offen? Schön wäre sie bis 5. Juni.',
        'Noch unsicher? Sobald es feststeht, lässt sich die Antwort anpassen.',
        'Schon geantwortet? Der Termin ist neu. Passt er noch, genügt eine kurze Bestätigung.',
        'Hier geht es zur Einladung:'
      ].join('\n')
    );
  });

  test('never contains a secret link, also when the title does', () => {
    const title = `https://party.example/h/${TOKEN}`;
    for (const [, occasion, values] of SITUATIONS) {
      for (const text of [
        reminderText(occasion, { ...event, ...values, title }, 'de-CH', TOKEN),
        groupReminder([occasion], { ...event, ...values, title }, 'de-CH', TOKEN)
      ]) {
        expect(text.includes(TOKEN)).toBe(false);
        expect(text).toContain(WHEN['de-CH']);
      }
    }
  });
});
