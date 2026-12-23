import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createEvent } from './event.ts';

const DAY = 24 * 60 * 60 * 1000;
const dateIn = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
const TITLE = 'Sommerfest im Donaudampfschifffahrtsgesellschaftsgarten von Lena und Amir';

test.describe('the pages of the shortest way', () => {
  test.use({ locale: 'de-CH' });

  /** Opens every page of this package once, with invented data. */
  async function forEachPage(page: Page, check: (name: string) => Promise<void>) {
    await page.goto('/');
    await check('home');
    await page.goto('/new');
    await check('new');
    await page.getByLabel('Titel', { exact: true }).fill(TITLE);
    await page.getByLabel('Dein Name').fill('Lena Muster');
    const start = page.getByRole('group', { name: 'Beginn' });
    await start.getByLabel('Datum').fill('2020-01-01');
    await start.getByLabel('Uhrzeit').fill('18:00');
    const end = page.getByRole('group', { name: 'Ende' });
    await end.getByLabel('Datum').fill(dateIn(8));
    await page.getByRole('textbox', { name: 'Ort' }).fill('Gartenhaus');
    await page.getByRole('spinbutton').fill('3');
    await page.getByRole('button', { name: 'Veröffentlichen' }).click();
    await expect(page.locator('[aria-invalid=true]').first()).toBeVisible();
    await check('new with problems');
    await start.getByLabel('Datum').fill(dateIn(7));
    await end.getByLabel('Uhrzeit').fill('02:00');
    await page.getByRole('button', { name: 'Veröffentlichen' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(TITLE);
    await check('host without responses');
    const host = page.url();
    const invitation = host.replace(/\/host$/, '');
    await page.goto(invitation);
    await check('invitation');
    await page.getByLabel('Dein Name').fill('Mia Beispiel');
    await page.getByLabel('Ja', { exact: true }).check();
    await page.getByLabel('Erwachsene', { exact: true }).fill('1');
    await page.getByLabel('Kinder', { exact: true }).fill('2');
    await page.getByLabel('Notiz').fill('Wir bringen Kuchen mit.');
    await page.getByRole('button', { name: 'Antwort senden' }).click();
    await expect(page).toHaveURL(/\/reply$/);
    await check('reply');
    await page.goto(host);
    await check('host');
    await page.goto(`${host}/delete`);
    await check('delete');
    await page.getByRole('button', { name: 'Event löschen' }).click();
    await expect(page).toHaveURL(/\/deleted$/);
    await check('deleted');
  }

  for (const colorScheme of ['light', 'dark'] as const) {
    for (const width of [360, 1280]) {
      test(`have no known problem in ${colorScheme} mode, ${width} pixels wide`, async ({
        page,
        javaScriptEnabled
      }) => {
        test.skip(!javaScriptEnabled, 'axe needs JavaScript');
        await page.setViewportSize({ width, height: 800 });
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await forEachPage(page, async (name) => {
          const { violations } = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
            .analyze();
          expect(
            violations.map(({ id }) => id),
            name
          ).toEqual([]);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth
          );
          expect({ name, overflow }).toEqual({ name, overflow: 0 });
        });
      });
    }
  }
});

test.describe('the time zone of a new event', () => {
  test.use({ locale: 'en-GB', timezoneId: 'America/New_York' });
  const zone = (page: Page) => page.getByLabel('Time zone');

  test('is the one of the browser with JavaScript, otherwise the one of Zurich', async ({
    page,
    javaScriptEnabled
  }) => {
    await page.goto('/new');
    await expect(zone(page)).toHaveValue(javaScriptEnabled ? 'America/New_York' : 'Europe/Zurich');
  });

  test('stays what the visitor has chosen', async ({ page, javaScriptEnabled }) => {
    let release = () => {};
    const begun = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\.js$/, async (route) => {
      await begun;
      await route.continue();
    });
    await page.goto('/new', { waitUntil: 'commit' });
    await zone(page).selectOption('Asia/Tokyo');
    release();
    // The button of the stepper appears when the scripts are ready.
    if (javaScriptEnabled) await page.getByRole('button', { name: /^More/ }).waitFor();
    await expect(zone(page)).toHaveValue('Asia/Tokyo');
    // A rejected form brings back what was chosen, also when it is the preset one.
    for (const chosen of ['Asia/Tokyo', 'Europe/Zurich']) {
      await zone(page).selectOption(chosen);
      await page.getByLabel('Title', { exact: true }).fill('Party');
      await page.getByLabel('Your name').fill('Lena');
      const start = page.getByRole('group', { name: 'Start' });
      await start.getByLabel('Date').fill('2020-01-01');
      await start.getByLabel('Time').fill('18:00');
      await page.getByRole('button', { name: 'Publish' }).click();
      await expect(start.getByLabel('Date')).toHaveAttribute('aria-invalid', 'true');
      if (javaScriptEnabled) await page.getByRole('button', { name: /^More/ }).waitFor();
      await expect(zone(page)).toHaveValue(chosen);
    }
  });
});

test('an invitation without companions does not ask for them', async ({ page }) => {
  const { invitation } = await createEvent({ maxCompanions: 0 });
  await page.goto(invitation);
  await expect(page.locator('[name=status]').first()).toBeVisible();
  await expect(page.locator('[name^=companion]')).toHaveCount(0);
});
