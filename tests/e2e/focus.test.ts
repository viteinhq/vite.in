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
async function send(page: Page, fields: Fields) {
  const answer = page.waitForResponse((response) => response.request().method() === 'POST');
  const loaded = page.waitForEvent('load');
  await page.locator('form:has(select)').evaluate((element, values) => {
    const form = element as HTMLFormElement;
    for (const [name, value] of Object.entries(values)) {
      for (const field of form.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
        `[name=${name}]`
      )) {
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
  // At this height, the note is only partly visible at first.
  test.use({ viewport: { width: 1280, height: 831 } });

  test('the script shows the field and its message', async ({ page, javaScriptEnabled }) => {
    test.skip(!javaScriptEnabled, 'needs the script');
    await page.route('**/*.css', async (route) => {
      const response = await route.fetch();
      const styles = await response.text();
      await route.fulfill({
        response,
        body: styles.replaceAll('scroll-initial-target', 'unknown-property')
      });
    });
    await page.addInitScript(() => {
      CSS.supports = () => false;
    });
    const { invitation } = await createEvent({ maxCompanions: 3 });
    await page.goto(invitation);
    await settle(page);
    await send(page, { ...RESPONSE, note: 'Kuchen '.repeat(80) });
    expect(await look(page)).toEqual({ name: 'note', requests: 1, field: true, message: true });
  });
});
