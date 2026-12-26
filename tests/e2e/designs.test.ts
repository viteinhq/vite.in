import { expect, test, type Page } from '@playwright/test';
import { Pool } from 'pg';
import { MAX_HIGHLIGHT } from '../../src/lib/highlight.ts';
import { THEMES, VARIANTS, type Theme } from '../../src/lib/ui/themes.ts';
import { createEvent, databaseUrl } from './event.ts';
import { findOverflow } from './overflow.ts';

const DAY = 24 * 60 * 60 * 1000;
const DESIGNS = THEMES.flatMap((theme) =>
  VARIANTS.map((themeVariant) => ({ theme, themeVariant }))
);
const LONG_WORD = 'Donaudampfschifffahrtsgesellschaftskapitänsmützenabzeichen';
const FULL = {
  title: 'Lena wird 40',
  locationName: 'Gemeinschaftsgarten am Fluss',
  address: 'Musterweg 1\n8000 Zürich',
  description: 'Es gibt Kuchen.\n\nBring eine Jacke mit.',
  endsAt: new Date(Date.now() + 7 * DAY + 60 * 60 * 1000)
};

const query = async (text: string, values: unknown[]) => {
  const pool = new Pool({ connectionString: databaseUrl() });
  try {
    return (await pool.query<Record<string, unknown>>(text, values)).rows;
  } finally {
    await pool.end();
  }
};
const idOf = (address: string) => /\/e\/([^/]+)/.exec(address)?.[1] ?? '';
const read = async (address: string) => {
  const [row] = await query('select * from event where public_id = $1', [idOf(address)]);
  if (!row) throw new Error('The event is missing');
  return row;
};
const hasScripts = () => test.info().project.use.javaScriptEnabled !== false;
const settle = async (page: Page) => {
  if (hasScripts()) await expect(page.locator('#svelte-announcer')).toHaveCount(1);
};
const show = async (page: Page, address: string) => {
  await page.goto(address);
  await settle(page);
  await page.evaluate(() => document.fonts.ready);
};
const article = (page: Page) => page.locator('article');
const expectDesign = async (page: Page, theme: string, variant: number) => {
  await expect(article(page)).toHaveAttribute('data-theme', theme);
  await expect(article(page)).toHaveAttribute('data-variant', String(variant));
};

test.describe('difficult contents', () => {
  test.use({ locale: 'de-CH', viewport: { width: 360, height: 800 }, reducedMotion: 'reduce' });

  const CONTENTS = {
    'a title with 1 character': { title: 'X' },
    'a title with 40 characters': { title: 'Sommerfest im Garten mit Musik und Feuer' },
    'a title with 120 characters': { title: `${LONG_WORD} und `.repeat(2).slice(0, 120) },
    'a title of one very long word': { title: LONG_WORD },
    'a title of wide letters': { title: 'WWWWWWWW WWWWWWWWWWWWWWWW' },
    'neither place nor end': { locationName: null, address: null, endsAt: null },
    'an end on another day': { endsAt: new Date(Date.now() + 10 * DAY) },
    'emojis everywhere': {
      title: '🎉🎂 Lena wird 40 🥳',
      hostName: '👩🏽‍🎤 Lena',
      locationName: '🌳 Garten',
      description: '🎶🔥🍰'.repeat(60)
    },
    '4000 characters of description': {
      description: `${LONG_WORD} und Kuchen. `.repeat(60).slice(0, 4000)
    },
    'a long name of the host': { hostName: `${LONG_WORD}${LONG_WORD}`.slice(0, 80) }
  };
  for (const theme of THEMES) {
    for (const [what, values] of Object.entries(CONTENTS)) {
      test(`${theme} has room for ${what}`, async ({ page }) => {
        const { invitation } = await createEvent({ ...FULL, locale: 'de-CH', theme, ...values });
        await show(page, invitation);
        for (const [width, fontSize] of [
          [320, '200%'],
          [320, '100%'],
          [360, '100%']
        ] as const) {
          await page.setViewportSize({ width, height: 800 });
          expect(await findOverflow(page, fontSize), `${width} pixels, ${fontSize}`).toEqual([]);
        }
        // The whole text is there, and nothing stands on something else.
        const title = 'title' in values ? values.title : FULL.title;
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
        const boxes = await article(page)
          .locator('.title, .stage, .facts, .host, .description, .form')
          .evaluateAll((parts) =>
            parts.map((part) => {
              const { top, bottom } = part.getBoundingClientRect();
              return { name: part.classList.item(0), top, bottom };
            })
          );
        expect(boxes.length).toBeGreaterThan(3);
        const sorted = boxes.toSorted((a, b) => a.top - b.top);
        for (const [index, box] of sorted.entries()) {
          const next = sorted[index + 1];
          if (next)
            expect(next.top, `${box.name}, ${next.name}`).toBeGreaterThanOrEqual(box.bottom - 1);
        }
      });
    }
  }
});

test.describe('beside each other', () => {
  test.use({ locale: 'de-CH', reducedMotion: 'reduce' });

  for (const theme of THEMES) {
    test(`the details and the form of ${theme} keep their distance`, async ({ page }) => {
      const { invitation } = await createEvent({
        ...{ ...FULL, theme, locale: 'de-CH', endsAt: new Date(Date.now() + 10 * DAY) },
        locationName: 'Gemeinschaftsgarten der Genossenschaft am grossen Fluss hinter dem Bahnhof',
        description: 'Es gibt Feuer, lange Tische und viel zu viel Kuchen. '.repeat(12)
      });
      await show(page, invitation);
      for (const width of [1024, 1100, 1280, 1920]) {
        await page.setViewportSize({ width, height: 800 });
        const gap = await article(page).evaluate((element) => {
          const form = element.querySelector('.form');
          if (!form) throw new Error('The form is missing');
          const lines = [...element.querySelectorAll('.details p')].flatMap((text) => {
            const range = document.createRange();
            range.selectNodeContents(text);
            return [...range.getClientRects()];
          });
          const { left } = form.getBoundingClientRect();
          return left - Math.max(...lines.map(({ right }) => right));
        });
        expect(gap, `${width} pixels`).toBeGreaterThanOrEqual(32);
        expect(await findOverflow(page), `${width} pixels`).toEqual([]);
      }
    });
  }
});

test.describe('the first screen', () => {
  test.use({ locale: 'de-CH', viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });

  for (const theme of THEMES) {
    test(`of ${theme} shows the form beside a very long description`, async ({ page }) => {
      const description = 'Es gibt Feuer, lange Tische und viel zu viel Kuchen. '.repeat(80);
      const { invitation } = await createEvent({
        ...{ ...FULL, theme, locale: 'de-CH', description: description.slice(0, 4000) }
      });
      await show(page, invitation);
      const top = async (selector: string) =>
        (await page.locator(selector).boundingBox())?.y ?? Infinity;
      const name = await page.locator('.form input[type=text]').first().boundingBox();
      expect((name?.y ?? Infinity) + (name?.height ?? 0)).toBeLessThan(800);
      // A form beside a card begins where the card begins.
      if (theme === 'briefkarte') {
        expect(Math.abs((await top('.form')) - (await top('header')))).toBeLessThanOrEqual(1);
      }
    });
  }
});

test.describe('the highlight', () => {
  test.use({ locale: 'de-CH', reducedMotion: 'reduce' });

  const HIGHLIGHTS = [
    ...Array.from({ length: MAX_HIGHLIGHT }, (_, index) => 'W'.repeat(index + 1)),
    ...[
      '1',
      '40',
      '100',
      '14.',
      'JA!',
      'Hygge',
      'ÄÖÜ',
      'j',
      'Qg',
      '🎉',
      '👩🏽‍🎤🎂',
      '🎉🎂🥳🎈🎁🍰',
      '100000',
      '½',
      '花見',
      // Digits that are emojis, wide letters, and characters whose width depends on the system.
      '5️⃣',
      '4️⃣0️⃣',
      '%%%%%%',
      'ŒŒŒŒŒŒ',
      'ŴŴŴŴŴŴ',
      // Accents high above a capital letter, one of them with two.
      'ÅÅ',
      'Ấgjy',
      'Щенок',
      '﷽﷽﷽﷽﷽﷽',
      '௵௵',
      'JA﷽!',
      'नमः',
      'سلام',
      // Letters and symbols that lean out of their length, and some beside each other.
      '✓',
      'ƒ',
      'ﬁ',
      'Ü40',
      'JA 40',
      '€50',
      'm²',
      '¥99',
      '₺₹',
      'عيد 40',
      // Letters that only some fonts have, and characters with a variant.
      'ḦḦḦḦḦḦ',
      '葛\u{e0100}'.repeat(6),
      // Joined emojis that are in no list, so each system draws them in its own way.
      '🏳\u200d🌈❤\u200d🔥👁\u200d🗨🐱\u200d👤🇽🇽★🏽'
    ]
  ];
  for (const theme of THEMES) {
    test(`of ${theme} is shown whole, with a reserve for wider letters`, async ({
      page,
      context
    }) => {
      test.skip(!hasScripts(), 'The style is the same without scripts');
      test.slow();
      // The policy of the app allows no pictures inside a script, so an empty page compares them.
      const empty = await context.newPage();
      /** The largest difference between two pictures, from 0 to 255 for each colour of a point. */
      const difference = (pictures: Buffer[]) =>
        empty.evaluate(
          async (sources) => {
            const [a, b] = await Promise.all(
              sources.map(async (source) => {
                const image = new Image();
                image.src = `data:image/png;base64,${source}`;
                await image.decode();
                const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d');
                canvas?.drawImage(image, 0, 0);
                return canvas?.getImageData(0, 0, image.width, image.height).data;
              })
            );
            if (!a || !b || a.length !== b.length) return 255;
            let most = 0;
            for (const [index, value] of a.entries()) {
              most = Math.max(most, Math.abs(value - (b[index] ?? 0)));
            }
            return most;
          },
          pictures.map((picture) => picture.toString('base64'))
        );
      const { invitation } = await createEvent({ ...FULL, theme });
      for (const highlight of HIGHLIGHTS) {
        await query('update event set highlight = $1 where public_id = $2', [
          ...[highlight, idOf(invitation)]
        ]);
        await show(page, invitation);
        await expect(page.locator('.highlight')).toContainText(highlight);
        for (const [width, fontSize] of [
          [320, '200%'],
          [320, '100%'],
          [360, '100%'],
          [768, '100%'],
          [1280, '100%']
        ] as const) {
          const place = `${highlight}, ${width} pixels, ${fontSize}`;
          await page.setViewportSize({ width, height: 800 });
          expect(await findOverflow(page, fontSize), place).toEqual([]);
          const text = page.locator('.highlight .text');
          const { used, room, disc, size } = await text.evaluate((element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            // Drawn letters have a length of their own, with empty room at both ends of the picture.
            const drawn = element.querySelector('svg text') ?? range;
            const stage = element.closest('.stage');
            if (!stage) throw new Error('The figure is missing');
            return {
              used: drawn.getBoundingClientRect().width,
              room: stage.getBoundingClientRect().width,
              disc: element.closest('.figure')?.getBoundingClientRect().width ?? 0,
              size: parseFloat(getComputedStyle(element).fontSize)
            };
          });
          expect(used / room, place).toBeLessThan(0.97);
          // The moon does not grow with the text, and is narrower where the text ends.
          if (theme === 'papiergarten') expect(used / disc, place).toBeLessThan(0.87);
          expect(size, place).toBeGreaterThanOrEqual(theme === 'briefkarte' ? 24 : 16);
          if (width === 320 || width === 768) continue;
          // Without the box that keeps marks inside, the picture is the same: it cuts nothing off.
          const pictures = [await page.locator('.stage').screenshot()];
          const setOverflow = (value: string) =>
            text.evaluate((element, overflow) => {
              for (const box of [element, ...element.querySelectorAll('svg')]) {
                box.style.overflow = overflow;
              }
            }, value);
          await setOverflow('visible');
          pictures.push(await page.locator('.stage').screenshot());
          await setOverflow('');
          expect(await difference(pictures), place).toBeLessThan(25);
        }
      }
    });

    test(`of ${theme} has room for the emojis of every system`, async ({ page }) => {
      const { invitation } = await createEvent({ ...FULL, theme, highlight: '🎉🎂🥳🎈🎁🍰' });
      await show(page, invitation);
      for (const [width, fontSize] of [
        [320, '200%'],
        [320, '100%'],
        [360, '100%'],
        [1280, '100%']
      ] as const) {
        await page.setViewportSize({ width, height: 800 });
        // The widest known ones are those of Windows, with 1.37 times the size of the font.
        const { used, room } = await page.locator('.highlight .text').evaluate((element, size) => {
          document.documentElement.style.fontSize = size;
          const range = document.createRange();
          range.selectNodeContents(element);
          const font = parseFloat(getComputedStyle(element).fontSize);
          element.style.letterSpacing = '';
          const own = range.getBoundingClientRect().width / 6;
          element.style.letterSpacing = `${Math.max(0, 1.37 * font - own)}px`;
          const stage = element.closest('.stage');
          return {
            used: range.getBoundingClientRect().width,
            room: stage?.getBoundingClientRect().width ?? 0
          };
        }, fontSize);
        expect(used / room, `${width} pixels, ${fontSize}`).toBeLessThan(0.97);
        expect(await findOverflow(page, fontSize), `${width} pixels, ${fontSize}`).toEqual([]);
      }
    });

    test(`of ${theme} stays within its box with many marks`, async ({ page }) => {
      const highlight = `A${'\u0301'.repeat(80)}`;
      const { invitation } = await createEvent({ ...FULL, theme, highlight });
      await page.setViewportSize({ width: 360, height: 800 });
      await show(page, invitation);
      const tooWide = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(tooWide).toBe(0);
      const text = page.locator('.highlight .text');
      await expect(text).toHaveCSS('overflow', 'clip');
      const inside = await text.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const around = element.closest('.figure')?.getBoundingClientRect();
        return around && box.top >= around.top - 1 && box.bottom <= around.bottom + 1;
      });
      expect(inside).toBe(true);
    });
  }

  for (const theme of THEMES) {
    test(`of ${theme} stands in the order in which it is read`, async ({ page }) => {
      const { invitation } = await createEvent({ ...FULL, theme });
      await page.setViewportSize({ width: 360, height: 800 });
      // Left the text, right what the eye sees from left to right, without vowel marks.
      for (const [highlight, expected] of [
        ['שלום', 'םולש'],
        ['שָׁלוֹם', 'םולש'],
        ['שלום!', '!םולש'],
        ['أب وأم', 'مأو بأ'],
        ['عيد 40', '40 ديع'],
        ['40 עיד', 'דיע 40'],
        ['JA ﷽!', 'JA ﷽!'],
        ['40 ½', '40 ½']
      ] as const) {
        await query('update event set highlight = $1 where public_id = $2', [
          ...[highlight, idOf(invitation)]
        ]);
        await show(page, invitation);
        const seen = await page.locator('.highlight .text').evaluate((element) => {
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
          const found: { character: string; x: number }[] = [];
          while (walker.nextNode()) {
            const node = walker.currentNode;
            if (!(node instanceof Text) || node.parentElement?.closest('.visually-hidden'))
              continue;
            const drawn = node.parentElement?.closest('text');
            const start = node.data.length - node.data.trimStart().length;
            for (const { segment, index } of new Intl.Segmenter().segment(node.data)) {
              const range = document.createRange();
              range.setStart(node, index);
              range.setEnd(node, index + segment.length);
              const box = range.getBoundingClientRect();
              const matrix = drawn?.getScreenCTM();
              if (!segment.trim() && (index < start || index >= node.data.trimEnd().length))
                continue;
              // The browser knows where a drawn character starts and ends.
              const x =
                drawn && matrix
                  ? new DOMPoint(
                      drawn.getExtentOfChar(index - start).x +
                        drawn.getExtentOfChar(index - start).width / 2,
                      0
                    ).matrixTransform(matrix).x
                  : box.left + box.width / 2;
              found.push({ character: [...segment.normalize('NFC')][0] ?? '', x });
            }
          }
          return found
            .toSorted((a, b) => a.x - b.x)
            .map(({ character }) => character)
            .join('');
        });
        expect(seen, highlight).toBe(expected);
      }
    });
  }

  test('has its point inside of the last nought or beside the text', async ({ page, context }) => {
    test.skip(!hasScripts(), 'The style is the same without scripts');
    const empty = await context.newPage();
    const { invitation } = await createEvent({ ...FULL, theme: 'plakat', themeVariant: 1 });
    await page.setViewportSize({ width: 360, height: 800 });
    for (const highlight of [
      '40',
      'JA!',
      '14',
      'Ü40',
      'JA 40',
      '€50',
      'm²',
      'עיד 40',
      '½ 40',
      '₺50',
      'عيد 40'
    ]) {
      await query('update event set highlight = $1 where public_id = $2', [
        ...[highlight, idOf(invitation)]
      ]);
      await show(page, invitation);
      const picture = await page.locator('.stage').screenshot();
      const { point, letters } = await empty.evaluate(async (source) => {
        const image = new Image();
        image.src = `data:image/png;base64,${source}`;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d');
        canvas?.drawImage(image, 0, 0);
        const { data } = canvas?.getImageData(0, 0, image.width, image.height) ?? { data: [] };
        /** The first and the last line with this colour. */
        const lines = (matches: (red: number, green: number, blue: number) => boolean) => {
          const found: number[] = [];
          for (let place = 0; place < data.length; place += 4) {
            const [red = 0, green = 0, blue = 0] = data.slice(place, place + 3);
            if (matches(red, green, blue)) found.push(Math.floor(place / 4 / image.width));
          }
          return { first: found[0] ?? -1, last: found.at(-1) ?? -1 };
        };
        return {
          point: lines((red, green, blue) => blue > 150 && red < 90 && green < 90),
          letters: lines((red, green, blue) => Math.max(red, green, blue) < 60)
        };
      }, picture.toString('base64'));
      expect(point.first, highlight).toBeGreaterThan(letters.first);
      expect(point.last, highlight).toBeLessThanOrEqual(letters.last + 1);
    }
  });

  test('keeps the shape of common symbols and words', async ({ page }) => {
    const WORDS = [
      'أهلا',
      'سلام',
      'حفلة',
      'مبروك',
      'नमः',
      'पार्टी',
      'นำ',
      'สวัสดี',
      'שָׁלוֹם',
      'Tiệc',
      '⁴⁰'
    ];
    const { invitation } = await createEvent({ ...FULL, theme: 'plakat' });
    for (const highlight of [
      '²',
      'm²',
      '¥99',
      '€50',
      '£5',
      '₹',
      '₺',
      '½',
      '20 °',
      '±1',
      '™',
      ...WORDS
    ]) {
      await query('update event set highlight = $1 where public_id = $2', [
        ...[highlight, idOf(invitation)]
      ]);
      await show(page, invitation);
      // How much wider than its font a drawn text is. All others have the width of their font.
      const stretched = await page.locator('.highlight .text').evaluate((element) =>
        [...element.querySelectorAll('text')].map((text) => {
          const length = text.textLength.baseVal.value;
          text.removeAttribute('textLength');
          return length / text.getComputedTextLength();
        })
      );
      for (const factor of stretched) {
        expect(factor, highlight).toBeGreaterThan(0.6);
        expect(factor, highlight).toBeLessThan(1.5);
      }
    }
  });

  test('fills most of the width of a poster', async ({ page }) => {
    const { invitation } = await createEvent({ ...FULL, theme: 'plakat', highlight: '40' });
    await page.setViewportSize({ width: 360, height: 800 });
    await show(page, invitation);
    const share = await page
      .locator('.highlight .text')
      .evaluate((text) => text.getBoundingClientRect().width / innerWidth);
    expect(share).toBeGreaterThan(0.7);
  });

  test('is replaced by what the template has', async ({ page }) => {
    const startsAt = new Date(Date.now() + 9 * DAY);
    // The day in the time zone of the event, which can be another one than here.
    const timezone = 'Pacific/Kiritimati';
    const day = new Intl.DateTimeFormat('en', { day: 'numeric', timeZone: timezone });
    const expected = {
      plakat: day.format(startsAt),
      papiergarten: '',
      briefkarte: 'É'
    };
    for (const theme of THEMES) {
      const { invitation } = await createEvent({
        ...{ title: 'Party', theme, startsAt, timezone, hostName: 'élodie' }
      });
      await show(page, invitation);
      const shown = await page.locator('.figure').innerText();
      expect(shown.trim().replace('.', ''), theme).toBe(expected[theme]);
      // It repeats what the invitation says anyway, so nobody has to hear it.
      for (const part of await page.locator('.figure > *').all()) {
        await expect(part).toHaveAttribute('aria-hidden', 'true');
      }
    }
  });
});

for (const locale of ['de-CH', 'en-GB']) {
  test.describe(`what can be read in ${locale}`, () => {
    test.use({ locale });

    // The second one is drawn, so the text for screen readers stands beside it.
    for (const highlight of ['JA!', 'سلام', null]) {
      test(`is the same in every design with ${highlight ?? 'no highlight'}`, async ({ page }) => {
        const { invitation } = await createEvent({ ...FULL, locale, highlight });
        const texts = new Set<string>();
        for (const { theme, themeVariant } of DESIGNS) {
          await query('update event set theme = $1, theme_variant = $2 where public_id = $3', [
            ...[theme, themeVariant, idOf(invitation)]
          ]);
          await show(page, invitation);
          await expectDesign(page, theme, themeVariant);
          texts.add(await page.locator('body').ariaSnapshot());
        }
        expect(texts.size).toBe(1);
        const [text = ''] = texts;
        expect(text).toContain('Lena wird 40');
        expect(text.split(highlight ?? 'JA!')).toHaveLength(highlight ? 2 : 1);
      });
    }
  });
}

test.describe('the first visit', () => {
  /** Texts of exactly this length that hardly repeat, with letters from both parts of a font. */
  const texts = () => {
    let state = 1;
    const letters = 'aeinrstdhulcgmobwfkzvpäöüéłčšžőęąńř';
    const next = (below: number) => {
      state = (state * 48271) % 2147483647;
      return state % below;
    };
    return (length: number) => {
      let text = 'Ł';
      while (text.length < length - 1) {
        text += next(7) === 0 && !text.endsWith(' ') ? ' ' : (letters[next(letters.length)] ?? '');
      }
      return `${text}ž`;
    };
  };
  const FONTS: Record<Theme, string[]> = {
    plakat: ['archivo'],
    papiergarten: ['bricolage-grotesque'],
    briefkarte: ['bodoni-moda', 'instrument-sans']
  };
  for (const theme of THEMES) {
    test(`of ${theme} loads its own fonts only, and at most 300 KB`, async ({ page }) => {
      const { invitation } = await createEvent({
        ...{ ...FULL, theme, highlight: 'JA!', hostName: 'Zoë Łukasz' }
      });
      const finished: Promise<{ path: string; bytes: number }>[] = [];
      page.on('requestfinished', (request) => {
        finished.push(
          request.sizes().then(({ responseBodySize, responseHeadersSize }) => ({
            path: new URL(request.url()).pathname,
            bytes: responseBodySize + responseHeadersSize
          }))
        );
      });
      await page.goto(invitation, { waitUntil: 'networkidle' });
      const files = await Promise.all(finished);
      const fonts = files.filter(({ path }) => path.endsWith('.woff2'));
      expect(fonts.length).toBeGreaterThan(0);
      const foreign = fonts.filter(
        ({ path }) => !FONTS[theme].some((name) => path.split('/').at(-1)?.startsWith(name))
      );
      expect(foreign).toEqual([]);
      const total = files.reduce((sum, { bytes }) => sum + bytes, 0);
      test.info().annotations.push({ type: 'bytes', description: `${theme}: ${total}` });
      expect(total).toBeGreaterThan(10_000);
      expect(total).toBeLessThanOrEqual(300_000);
    });

    test(`of ${theme} with everything a host can add takes at most 300 KB`, async ({ page }) => {
      const text = texts();
      const { invitation } = await createEvent({
        ...{ ...FULL, theme, highlight: 'JA!', hostName: text(80), title: text(120) },
        ...{ locationName: text(80), address: text(500), description: text(4000) },
        ...{ rsvpDate: new Date(Date.now() + 3 * DAY).toISOString().slice(0, 10) },
        ...{ silenceMeans: 'no', maxCompanions: 10 }
      });
      for (let position = 1; position <= 5; position++) {
        await query(
          `insert into question (event_id, label, type, options, required, position)
           select id, $2, 'choice', $3, false, $4 from event where public_id = $1`,
          [idOf(invitation), text(200), Array.from({ length: 8 }, () => text(80)), position]
        );
      }
      // Everything has changed, so the old values stand on the page, too.
      await query(
        `update event set details_changed_at = now(), previous_details = jsonb_build_object(
           'startsAt', starts_at - interval '1 day', 'endsAt', null, 'timezone', 'Asia/Tokyo',
           'locationName', $2::text, 'address', $3::text) where public_id = $1`,
        [idOf(invitation), text(80), text(500)]
      );
      const sizes: Promise<number>[] = [];
      page.on('requestfinished', (request) => {
        sizes.push(
          request.sizes().then((size) => size.responseBodySize + size.responseHeadersSize)
        );
      });
      await page.goto(invitation, { waitUntil: 'networkidle' });
      await expect(page.locator('fieldset .face')).toHaveCount(3 + 5 * 9);
      const total = (await Promise.all(sizes)).reduce((sum, bytes) => sum + bytes, 0);
      test.info().annotations.push({ type: 'bytes', description: `${theme} heavy: ${total}` });
      expect(total).toBeLessThanOrEqual(300_000);
    });
  }
});

const TEXTS = {
  'de-CH': {
    template: 'Vorlage',
    colours: 'Farben',
    names: { plakat: 'Plakat', papiergarten: 'Papiergarten', briefkarte: 'Briefkarte' },
    variants: {
      plakat: ['Gelb', 'Kobalt', 'Rosa'],
      papiergarten: ['Nacht', 'Tag', 'Abendrot'],
      briefkarte: ['Taubenblau', 'Salbei', 'Mitternacht']
    },
    highlight: 'Blickfang (freiwillig)',
    long: 'Der Blickfang darf höchstens 6 Zeichen haben.',
    preview: 'Vorschau ansehen',
    publish: 'Veröffentlichen',
    save: 'Änderungen speichern'
  },
  'en-GB': {
    template: 'Template',
    colours: 'Colours',
    names: { plakat: 'Poster', papiergarten: 'Paper garden', briefkarte: 'Letter card' },
    variants: {
      plakat: ['Yellow', 'Cobalt', 'Pink'],
      papiergarten: ['Night', 'Day', 'Sunset'],
      briefkarte: ['Dove blue', 'Sage', 'Midnight']
    },
    highlight: 'Highlight (optional)',
    long: 'The highlight can have 6 characters at most.',
    preview: 'Show preview',
    publish: 'Publish',
    save: 'Save changes'
  }
};
for (const locale of ['de-CH', 'en-GB'] as const) {
  test.describe(`the choice of a design in ${locale}`, () => {
    test.use({ locale, timezoneId: 'Europe/Zurich' });
    const t = TEXTS[locale];
    const template = (page: Page, theme: Theme) =>
      page
        .getByRole('radiogroup', { name: t.template })
        .getByRole('radio', { name: t.names[theme], exact: true });
    const colours = (page: Page) =>
      page.getByRole('radiogroup', { name: t.colours }).getByRole('radio');

    test('offers the colours of the chosen template', async ({ page }) => {
      await page.goto('/new');
      await settle(page);
      await expect(template(page, 'plakat')).toBeChecked();
      await expect(colours(page).first()).toBeChecked();
      for (const theme of [...THEMES].reverse()) {
        await template(page, theme).check();
        await expect(colours(page)).toHaveCount(3);
        for (const [index, name] of t.variants[theme].entries()) {
          await expect(colours(page).nth(index)).toHaveAccessibleName(name);
        }
      }
    });

    test('works for a new event, a draft and a published event, and changes nothing else', async ({
      page
    }) => {
      const title = `Design ${locale} ${String(hasScripts())}`;
      await page.goto('/new');
      await settle(page);
      await template(page, 'papiergarten').check();
      await colours(page).nth(2).check();
      await page.locator('[name=title]').fill(title);
      await page.getByLabel(t.highlight).fill('1234567');
      await page.locator('[name=host_name]').fill('Lena');
      await page
        .locator('[name=start_date]')
        .fill(new Date(Date.now() + 20 * DAY).toISOString().slice(0, 10));
      await page.locator('[name=start_time]').fill('18:00');
      await page.getByRole('button', { name: t.preview }).click();

      // A text that is too long comes back whole, and so does the design.
      const highlight = page.getByLabel(t.highlight);
      await expect(highlight).toHaveAccessibleDescription(new RegExp(t.long));
      await expect(highlight).toHaveValue('1234567');
      await expect(template(page, 'papiergarten')).toBeChecked();
      await expect(colours(page).nth(2)).toBeChecked();
      await highlight.fill(' 👩🏽‍🎤JA! ');
      await page.getByRole('button', { name: t.preview }).click();
      await expect(page).toHaveURL(/\/host\/preview$/);
      await expectDesign(page, 'papiergarten', 3);
      await expect(page.locator('.highlight')).toHaveText('👩🏽‍🎤JA!');
      const preview = page.url();
      const created = await read(preview);
      expect(created).toMatchObject({ theme: 'papiergarten', theme_variant: 3 });
      expect(created).toMatchObject({ title, highlight: '👩🏽‍🎤JA!' });

      const edit = preview.replace('/preview', '/edit');
      const change = async (next: Theme, index: number, button: string) => {
        await page.goto(edit);
        await settle(page);
        await template(page, next).check();
        await colours(page).nth(index).check();
        await page.getByRole('button', { name: button }).click();
        await expect(page).not.toHaveURL(edit);
        const stored = await read(preview);
        expect(stored).toMatchObject({ theme: next, theme_variant: index + 1 });
        return stored;
      };
      // Every change of a draft keeps it for longer.
      const same = { theme: '', theme_variant: 0, updated_at: '', delete_after: '' };
      expect({ ...(await change('briefkarte', 1, t.preview)), ...same }).toEqual({
        ...{ ...created, ...same }
      });
      await expectDesign(page, 'briefkarte', 2);
      await page.getByRole('button', { name: t.publish }).click();
      await expect(page).toHaveURL(/\/host$/);
      const published = await read(preview);
      const changed = await change('plakat', 1, t.save);
      const kept = { ...same, delete_after: published.delete_after };
      expect({ ...changed, ...same, delete_after: changed.delete_after }).toEqual({
        ...{ ...published, ...kept }
      });
      await page.goto(preview.replace('/host/preview', ''));
      await expectDesign(page, 'plakat', 2);
    });
  });
}

test('the names of the designs have a reserve, also where letters are a little wider', async ({
  page
}) => {
  for (const locale of ['de-CH', 'en-GB']) {
    await page.context().setExtraHTTPHeaders({ 'accept-language': locale });
    await page.goto('/new');
    await settle(page);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [320, 360, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      for (const [index, theme] of THEMES.entries()) {
        await page.locator('[name=theme]').nth(index).check();
        for (const variant of VARIANTS) {
          await page.locator(`[name=theme_variant][value="${variant}"]`).check();
          const reserves = await page.locator('.design .name:visible').evaluateAll((names) =>
            names.map((name) => {
              const text = [...name.childNodes].find((node) => node instanceof Text);
              if (!text) throw new Error('The name is missing');
              const range = document.createRange();
              // As wide as with letters of whole pixels, and with everything that stands beside it.
              let word = 0;
              for (let place = 0; place < text.length; place++) {
                range.setStart(text, place);
                range.setEnd(text, place + 1);
                word += Math.ceil(range.getBoundingClientRect().width - 0.01);
              }
              const { content, width, marginRight } = getComputedStyle(name, '::before');
              const mark =
                content === 'none' ? 0 : 13 + (parseFloat(width) || 0) + parseFloat(marginRight);
              return name.clientWidth - word - mark;
            })
          );
          // The choice has a mark, so that it does not depend on a colour.
          const marks = await page.locator('.design label:visible').evaluateAll((labels) =>
            labels.map((label) => {
              const face = label.querySelector('.face');
              return {
                isMarked: face !== null && getComputedStyle(face, '::after').content.includes('✓'),
                isChosen: label.querySelector('input')?.checked
              };
            })
          );
          expect(marks.filter(({ isMarked }) => isMarked)).toHaveLength(2);
          expect(marks.filter(({ isMarked, isChosen }) => isMarked !== isChosen)).toEqual([]);
          expect(reserves).toHaveLength(6);
          expect(
            Math.min(...reserves),
            `${locale}, ${theme} ${variant}, ${width} pixels`
          ).toBeGreaterThanOrEqual(3);
        }
      }
    }
  }
});

test('an old form that comes back shows the design of its event', async ({ page }) => {
  const design = { theme: 'briefkarte', themeVariant: 3, highlight: 'JA!' };
  for (const status of ['draft', 'published'] as const) {
    const { invitation, hostLink } = await createEvent({ ...FULL, ...design, status });
    await page.goto(hostLink);
    await page.goto(`${invitation}/host/edit`);
    await settle(page);
    // A form from before the designs has none of these fields.
    await page.locator('form:has([name=title])').evaluate((form) => {
      for (const field of form.querySelectorAll('[name^=theme], [name=highlight]')) field.remove();
      form.querySelector('[name=title]')?.removeAttribute('required');
    });
    await page.locator('[name=title]').fill('');
    const answer = page.waitForResponse((response) => response.request().method() === 'POST');
    await page.locator('form:has([name=title]) button:not([type=button])').click();
    expect((await answer).status()).toBe(400);
    await expect(page.locator('[name=title]')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('[name=theme][value=briefkarte]')).toBeChecked();
    await expect(page.locator('[name=theme_variant][value="3"]')).toBeChecked();
    await expect(page.locator('[name=highlight]')).toHaveValue('JA!');
    expect(await read(invitation)).toMatchObject({ theme: 'briefkarte', theme_variant: 3 });
  }
});

test('the live preview follows the choice at once', async ({ page }) => {
  test.skip(!hasScripts(), 'Needs scripts');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/new');
  await settle(page);
  await expectDesign(page, 'plakat', 1);
  const themes = page.locator('[name=theme]');
  await themes.nth(0).focus();
  for (const [index, theme] of THEMES.entries()) {
    if (index > 0) await page.keyboard.press('ArrowRight');
    await expect(themes.nth(index)).toBeChecked();
    for (const variant of VARIANTS) {
      await page
        .locator('[name=theme_variant]')
        .nth(variant - 1)
        .check();
      await expectDesign(page, theme, variant);
    }
    await themes.nth(index).focus();
  }
  await page.locator('[name=highlight]').fill('40');
  await expect(article(page).locator('.highlight')).toHaveText('40');
});

test('the choice needs none of the fonts of the templates', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const fonts: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'font') fonts.push(request.url().split('/').at(-1) ?? '');
  });
  await page.goto('/new', { waitUntil: 'networkidle' });
  expect(fonts.length).toBeGreaterThan(0);
  expect(fonts.filter((name) => !name.startsWith('archivo'))).toEqual([]);
});

test('an unknown design becomes the first one on every page', async ({ page }) => {
  for (const [theme, themeVariant] of [
    ['plain', 1],
    ['briefkarte', 4],
    ['briefkarte', -1],
    ['constructor', 2]
  ] as const) {
    for (const status of ['draft', 'published'] as const) {
      const { invitation, hostLink } = await createEvent({ theme, themeVariant, status });
      await page.goto(hostLink);
      await expect(page).toHaveURL(status === 'draft' ? /\/host\/preview$/ : /\/host$/);
      if (status === 'draft') await expectDesign(page, 'plakat', 1);
      await page.goto(`${invitation}/host/edit`);
      await settle(page);
      await expect(page.locator('[name=theme][value=plakat]')).toBeChecked();
      await expect(page.locator('[name=theme_variant][value="1"]')).toBeChecked();
      if (status === 'published') {
        const answer = await page.goto(invitation);
        expect(answer?.status()).toBe(200);
        await expectDesign(page, 'plakat', 1);
      }
    }
  }
});
