import { expect, test, type Page } from '@playwright/test';
import { createEvent } from './event.ts';

// A form that the server has rejected starts at the first field that needs a correction.

test.describe.configure({ mode: 'parallel' });

const dateIn = (days: number) =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

const EVENT = {
  title: 'Sommerfest',
  host_name: 'Lena',
  start_date: dateIn(7),
  start_time: '18:00',
  end_date: '',
  end_time: '',
  time_zone: 'Europe/Zurich',
  location: '',
  address: '',
  description: '',
  locale: 'de-CH',
  max_companions: '3'
};
const RESPONSE = {
  name: 'Mia',
  status: 'yes',
  age: 'adult',
  companion_adults: '0',
  companion_children: '0',
  note: ''
};
type Fields = Record<string, string>;

/** One wrong value for every field, by the name of the field that gets the focus. */
const WRONG_EVENTS: [string, Fields][] = [
  ['title', { title: '' }],
  ['host_name', { host_name: '' }],
  ['start_date', { start_date: '2020-01-01' }],
  ['start_time', { start_time: '' }],
  ['end_date', { end_date: dateIn(6), end_time: '10:00' }],
  ['end_time', { end_date: dateIn(8) }],
  ['time_zone', { time_zone: 'Mars/Phobos' }],
  ['location', { location: 'x'.repeat(90) }],
  ['address', { address: 'Gasse '.repeat(100) }],
  ['description', { description: 'Kuchen '.repeat(600) }],
  ['locale', { locale: 'fr' }],
  ['max_companions', { max_companions: '11' }]
];
const WRONG_RESPONSES: [string, Fields][] = [
  ['name', { name: '' }],
  ['status', { status: '' }],
  ['age', { age: 'old' }],
  ['companion_adults', { companion_adults: '4' }],
  ['companion_children', { companion_adults: '2', companion_children: '2' }],
  ['note', { note: 'Kuchen '.repeat(80) }]
];

/** Waits until the scripts have taken over the page, if there are any, and until it stands still. */
async function settle(page: Page) {
  if (test.info().project.use.javaScriptEnabled !== false) {
    await expect(page.locator('#svelte-announcer')).toHaveCount(1);
  }
  const position = () =>
    page.evaluate(() => `${scrollY} ${document.activeElement?.getAttribute('name')}`);
  let before: string;
  do {
    before = await position();
    await page.waitForTimeout(100);
  } while ((await position()) !== before);
}

/** Sends a form with exactly these values. Browsers check some of them, other programs do not. */
async function submit(page: Page, fields: Fields) {
  const answer = page.waitForResponse((response) => response.request().method() === 'POST');
  await page.locator('form:has(select)').evaluate((element, values) => {
    const form = element as HTMLFormElement;
    for (const [name, value] of Object.entries(values)) {
      for (const field of form.querySelectorAll<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >(`[name=${name}]`)) {
        if (field instanceof HTMLInputElement && field.type === 'radio') {
          field.checked = field.value === value;
        } else if (field instanceof HTMLSelectElement) {
          field.replaceChildren(new Option(value, value, true, true));
        } else {
          field.value = value;
        }
      }
    }
    form.submit();
  }, fields);
  expect((await answer).status()).toBe(400);
}

/** Sends a form and waits for the page that shows its problem. */
async function send(page: Page, fields: Fields) {
  const loaded = page.waitForEvent('load');
  await submit(page, fields);
  await loaded;
  await settle(page);
}

/** Where the focus is, and what of the field and its message lies outside of the window. */
const look = (page: Page) =>
  page.evaluate(() => {
    const field = document.activeElement;
    const group = field?.closest('[role=radiogroup]');
    const ids = (group ?? field)?.getAttribute('aria-describedby')?.split(' ') ?? [];
    const message = document.getElementById(ids.find((id) => id.endsWith('-error')) ?? '');
    const isVisible = (element: Element | null | undefined) => {
      if (!element) return false;
      const { top, bottom } = element.getBoundingClientRect();
      // Browsers scroll by whole pixels.
      return top >= -1 && bottom <= innerHeight + 1;
    };
    return {
      name: field?.getAttribute('name'),
      requests: document.querySelectorAll('[autofocus]').length,
      field: isVisible(field),
      message: isVisible(message)
    };
  });

for (const locale of ['de-CH', 'en-GB']) {
  for (const [width, height] of [
    [360, 400],
    [360, 640],
    [390, 740],
    [1280, 720]
  ] as const) {
    test.describe(`in ${locale} on ${width} x ${height}`, () => {
      test.use({ locale, viewport: { width, height } });
      test.setTimeout(120_000);

      test('field and message of every problem are visible', async ({ page }) => {
        const { invitation } = await createEvent({ locale, maxCompanions: 3 });
        await page.goto(invitation);
        await page.locator('[name=name]').fill('Mia');
        await page.locator('[name=status][value=yes]').check();
        await page.locator('form:has(select) button').last().click();
        await expect(page).toHaveURL(/\/reply$/);

        const found: object[] = [];
        const expected: object[] = [];
        for (const [address, valid, wrong] of [
          ['/new', EVENT, WRONG_EVENTS],
          [invitation, RESPONSE, WRONG_RESPONSES],
          [`${invitation}/reply`, RESPONSE, WRONG_RESPONSES]
        ] as const) {
          const kind = address.replace(invitation, 'invitation');
          for (const [name, values] of wrong) {
            // Coming from another page. The browser would keep the position of the same one.
            await page.goto('/');
            await page.goto(address);
            await settle(page);
            // A normal visit starts at the top.
            expect(await page.evaluate(() => [scrollY, document.activeElement?.tagName])).toEqual([
              0,
              'BODY'
            ]);
            await send(page, { ...valid, ...values });
            found.push({ kind, ...(await look(page)) });
            expected.push({ kind, name, requests: 1, field: true, message: true });
          }
        }
        expect(found).toEqual(expected);
      });
    });
  }
}

test.describe('in a browser that does not know where a page starts', () => {
  test.skip(({ javaScriptEnabled }) => !javaScriptEnabled, 'needs the script');

  /** Holds back the scripts of the page after `hold`, until `release`. */
  let scripts: { hold: () => void; release: () => void };

  test.beforeEach(async ({ page }) => {
    let released = Promise.resolve();
    let release = () => {};
    scripts = {
      hold: () => {
        released = new Promise((resolve) => (release = resolve));
      },
      release: () => release()
    };
    await page.route('**/*.js', async (route) => {
      await released;
      await route.continue();
    });
    await page.route('**/*.css', async (route) => {
      const response = await route.fetch();
      const styles = await response.text();
      await route.fulfill({
        response,
        // Safari does not use the margin for the focus either.
        body: styles.replaceAll(/scroll-(initial-target|margin-block)/g, 'unknown-property')
      });
    });
    await page.addInitScript(() => {
      CSS.supports = () => false;
    });
  });

  const open = async (page: Page, kind: string) => {
    const { invitation } = await createEvent({ maxCompanions: 3 });
    await page.goto(kind === '/new' ? kind : invitation);
    await settle(page);
  };
  /** What a visitor would notice. */
  const state = (page: Page) =>
    page.evaluate(() => {
      const field = document.activeElement as HTMLInputElement | null;
      return { position: scrollY, focus: field?.name, text: field?.value };
    });

  /**
   * Keeps every text in the font that is there first. Otherwise, a message could be outside of the
   * window for a moment, until the own font arrives and makes the page shorter.
   */
  const withoutFonts = (page: Page) => page.route('**/*.woff2', (route) => route.abort());

  /** Where a field and its message end, on a page that stands at the top. */
  const place = (page: Page, name: string) =>
    page.locator(`[name=${name}]`).evaluate((field) => ({
      end: field.getBoundingClientRect().bottom,
      message: field.closest('[data-field]')?.getBoundingClientRect().bottom ?? 0
    }));

  for (const [kind, name, fields] of [
    ['/new', 'max_companions', { ...EVENT, max_companions: '11' }],
    ['an invitation', 'note', { ...RESPONSE, note: 'Kuchen '.repeat(80) }]
  ] as const) {
    test(`the script shows the field and its message on ${kind}`, async ({ page }) => {
      await withoutFonts(page);
      await page.setViewportSize({ width: 360, height: 5000 });
      await open(page, kind);
      await send(page, fields);
      const { end } = await place(page, name);
      // The whole field is in the window at first, but its message is not. If the end of the field
      // was missing, too, the browser could scroll a little by itself.
      await page.setViewportSize({ width: 360, height: Math.ceil(end) + 4 });
      await open(page, kind);
      await send(page, fields);
      expect(await look(page)).toEqual({ name, requests: 1, field: true, message: true });
      expect((await state(page)).position).toBeGreaterThan(0);
    });

    test(`the script moves nothing on ${kind} when field and message are visible`, async ({
      page
    }) => {
      await withoutFonts(page);
      await page.setViewportSize({ width: 360, height: 5000 });
      await open(page, kind);
      await send(page, fields);
      const { message } = await place(page, name);
      await page.setViewportSize({ width: 360, height: Math.ceil(message) + 24 });
      await open(page, kind);
      await send(page, fields);
      expect(await look(page)).toEqual({ name, requests: 1, field: true, message: true });
      expect((await state(page)).position).toBe(0);
    });
  }

  test('a browser that knows it is left alone', async ({ page }) => {
    // Says that it knows the property, but does nothing. So only the script could scroll.
    await page.addInitScript(() => {
      CSS.supports = () => true;
    });
    const [name, fields] = ['max_companions', { ...EVENT, max_companions: '11' }] as const;
    await withoutFonts(page);
    await page.setViewportSize({ width: 360, height: 5000 });
    await open(page, '/new');
    await send(page, fields);
    const { end } = await place(page, name);
    await page.setViewportSize({ width: 360, height: Math.ceil(end) + 4 });
    await open(page, '/new');
    await send(page, fields);
    expect(await look(page)).toEqual({ name, requests: 1, field: true, message: false });
    expect((await state(page)).position).toBe(0);
  });

  for (const [kind, first, last, other, fieldsOfFirst, fieldsOfLast] of [
    [
      '/new',
      'host_name',
      'max_companions',
      'location',
      { ...EVENT, host_name: '' },
      { ...EVENT, max_companions: '11' }
    ],
    [
      'an invitation',
      'name',
      'note',
      'note',
      { ...RESPONSE, name: '' },
      { ...RESPONSE, note: 'Kuchen '.repeat(80) }
    ]
  ] as const) {
    test.describe(`with scripts that arrive late on ${kind}`, () => {
      test.use({ viewport: { width: 360, height: 640 } });

      /** Shows a problem without scripts, does something, and compares when the scripts are there. */
      const staysAfter = async (
        page: Page,
        name: string,
        fields: Fields,
        act: () => Promise<void>
      ) => {
        await open(page, kind);
        scripts.hold();
        try {
          await submit(page, fields);
          await expect(page.locator(`[name=${name}]`)).toBeFocused();
          await act();
          await expect(page.locator('#svelte-announcer')).toHaveCount(0);
          const before = await state(page);
          scripts.release();
          await settle(page);
          expect(await state(page)).toEqual(before);
          return before;
        } finally {
          scripts.release();
        }
      };
      /** The browser may have scrolled for the focus already, so the way counts from there. */
      const wheel = async (
        page: Page,
        distance: number,
        isThere: (y: number, start: number) => boolean
      ) => {
        const start = (await state(page)).position;
        await page.mouse.move(180, 300);
        await page.mouse.wheel(0, distance);
        await expect.poll(async () => isThere((await state(page)).position, start)).toBe(true);
      };

      test('a page that was scrolled beyond the field stays there', async ({ page }) => {
        const { focus } = await staysAfter(page, first, fieldsOfFirst, () =>
          wheel(page, 450, (y, start) => y >= start + 450)
        );
        expect(focus).toBe(first);
        // The field is above the window.
        expect(await look(page)).toMatchObject({ field: false, message: false });
      });

      test('a page that was scrolled a little stays there', async ({ page }) => {
        await staysAfter(page, first, fieldsOfFirst, () =>
          wheel(page, 300, (y, start) => y >= start + 300)
        );
      });

      test('a page that was scrolled back to the top stays there', async ({ page }) => {
        await staysAfter(page, last, fieldsOfLast, () => wheel(page, -3000, (y) => y === 0));
      });

      test('a page that was scrolled up from the field stays there', async ({ page }) => {
        const { position } = await staysAfter(page, last, fieldsOfLast, async () => {
          const box = await page.locator(`[name=${last}]`).boundingBox();
          // Only the upper end of the field stays in the window.
          const distance = Math.round((box?.y ?? 0) - 620);
          const start = (await state(page)).position;
          await wheel(page, distance, (y) => Math.abs(y - start - distance) <= 1);
        });
        expect(position).toBeGreaterThan(0);
      });

      test('a field above that somebody works in stays as it is', async ({ page }) => {
        // The field with the problem is in the window, too, so nothing has to scroll.
        await page.setViewportSize({ width: 360, height: 5000 });
        const before = await staysAfter(page, last, fieldsOfLast, async () => {
          await page.locator(`[name=${first}]`).fill('');
          await page.keyboard.type('Zoe');
        });
        expect(before).toEqual({ position: 0, focus: first, text: 'Zoe' });
      });

      test('a page whose empty place was clicked stays there', async ({ page }) => {
        const before = await staysAfter(page, first, fieldsOfFirst, async () => {
          await wheel(page, 450, (y, start) => y >= start + 450);
          // A click beside everything takes the focus from the field.
          await page.mouse.click(2, 300);
          await expect(page.locator('*:focus')).toHaveCount(0);
        });
        expect(before.focus).toBeUndefined();
        expect(before.position).toBeGreaterThanOrEqual(450);
      });

      test('a click at the top hides no message, and brings no focus back', async ({ page }) => {
        await withoutFonts(page);
        await page.setViewportSize({ width: 360, height: 5000 });
        await open(page, kind);
        await send(page, fieldsOfLast);
        const { end } = await place(page, last);
        await page.setViewportSize({ width: 360, height: Math.ceil(end) + 4 });
        await open(page, kind);
        scripts.hold();
        await submit(page, fieldsOfLast);
        await expect(page.locator(`[name=${last}]`)).toBeFocused();
        await page.mouse.click(2, 300);
        await expect(page.locator('*:focus')).toHaveCount(0);
        expect((await state(page)).position).toBe(0);
        scripts.release();
        await settle(page);
        const { position, focus } = await state(page);
        expect(focus).toBeUndefined();
        expect(position).toBeGreaterThan(0);
        await expect(page.locator('[data-field]:has([autofocus]) [id$=-error]')).toBeInViewport({
          ratio: 1
        });
      });

      test('another field that somebody works in stays as it is', async ({ page }) => {
        const before = await staysAfter(page, first, fieldsOfFirst, async () => {
          await page.locator(`[name=${other}]`).click();
          await page.keyboard.type('Zelt');
        });
        expect(before).toMatchObject({ focus: other, text: 'Zelt' });
        expect(before.position).toBeGreaterThan(0);
      });
    });
  }
});
