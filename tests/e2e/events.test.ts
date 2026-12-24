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
    const area = page.locator('summary', { hasText: 'Ende hinzufügen' });
    if (await area.isVisible()) await area.click();
    const end = page.getByRole('group', { name: 'Ende' });
    await end.getByLabel('Datum').fill(dateIn(8));
    await page.getByRole('textbox', { name: 'Ort' }).fill('Gartenhaus');
    await page.getByRole('spinbutton').fill('3');
    await page.getByLabel('Adresse').fill(`Musterweg 1\n${'Donaudampfschifffahrt'.repeat(4)}`);
    await page.getByLabel('Beschreibung').fill(`Kuchen\nhttps://${'party.'.repeat(20)}example`);
    await page.getByRole('button', { name: 'Vorschau ansehen' }).click();
    await expect(page.locator('[aria-invalid=true]').first()).toBeVisible();
    await check('new with problems');
    await start.getByLabel('Datum').fill(dateIn(7));
    await end.getByLabel('Uhrzeit').fill('02:00');
    const show = page.getByRole('button', { name: 'Vorschau', exact: true });
    if (await show.isVisible()) {
      await show.click();
      await expect(page.locator('article')).toBeVisible();
      await check('live preview');
      await page.getByRole('button', { name: 'Formular', exact: true }).click();
    }
    await page.getByRole('button', { name: 'Vorschau ansehen' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(TITLE);
    await check('preview');
    await page.getByRole('link', { name: 'Bearbeiten' }).click();
    await expect(page.getByLabel('Titel', { exact: true })).toHaveValue(TITLE);
    await check('edit a draft');
    await page.goBack();
    await page.getByRole('button', { name: 'Veröffentlichen' }).click();
    await expect(page.getByRole('link', { name: 'Einladung bearbeiten' })).toBeVisible();
    await check('host without responses');
    await page.getByRole('link', { name: 'Einladung bearbeiten' }).click();
    await expect(page.getByRole('button', { name: 'Änderungen speichern' })).toBeVisible();
    await check('edit');
    await page.goBack();
    await expect(page).toHaveURL(/\/host$/);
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
  const ZURICH = 'Europe/Zurich';
  const zone = (page: Page) => page.getByLabel('Time zone');
  /** The buttons of the stepper appear when the scripts are ready. */
  const ready = (page: Page) => page.getByRole('button', { name: /^More/ }).waitFor();
  /** Waits longer than the page needs for its own choice, to see that it makes none. */
  const stays = async (page: Page, expected: string) => {
    await ready(page);
    await page.waitForLoadState('load');
    await page.waitForTimeout(300);
    await expect(zone(page)).toHaveValue(expected);
  };
  const openSettings = (page: Page) =>
    page.locator('summary', { hasText: 'More settings' }).click();
  /** Uses the keyboard, so that the browser knows that somebody has chosen. */
  const choose = async (page: Page, first: string) => {
    if (!(await zone(page).isVisible())) await openSettings(page);
    await zone(page).focus();
    await page.keyboard.type(first);
    await page.keyboard.press('Tab');
  };
  const holdScripts = async (page: Page) => {
    let release = () => {};
    const begun = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\.js$/, async (route) => {
      await begun;
      await route.continue();
    });
    return release;
  };

  test('is the one of Zurich without JavaScript', async ({ page, javaScriptEnabled }) => {
    test.skip(javaScriptEnabled !== false);
    await page.goto('/new');
    await expect(zone(page)).toHaveValue(ZURICH);
  });

  test.describe('with JavaScript', () => {
    test.skip(({ javaScriptEnabled }) => javaScriptEnabled === false, 'Needs scripts');

    test('is the one of the browser on a new visit and after a reload', async ({ page }) => {
      await page.goto('/new');
      await expect(zone(page)).toHaveValue('America/New_York');
      await choose(page, 'Asia/Tok');
      await expect(zone(page)).toHaveValue('Asia/Tokyo');
      // Chromium empties the form.
      await page.reload();
      await expect(zone(page)).toHaveValue('America/New_York');
    });

    for (const visit of ['a new visit', 'a reload']) {
      test(`is the one of the browser when the scripts of ${visit} arrive late`, async ({
        page
      }) => {
        if (visit === 'a reload') await page.goto('/new');
        const release = await holdScripts(page);
        if (visit === 'a reload') await page.reload({ waitUntil: 'commit' });
        else await page.goto('/new', { waitUntil: 'commit' });
        // Other fields do not matter, also the one that is in use.
        await page.getByLabel('Title', { exact: true }).focus();
        await page.keyboard.type('Party');
        await page.getByLabel('Your name').focus();
        await page.keyboard.type('Lena');
        await expect(zone(page)).toHaveValue(ZURICH);
        release();
        await expect(zone(page)).toHaveValue('America/New_York');
        await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Party');
        await expect(page.getByLabel('Your name')).toHaveValue('Lena');
      });
    }

    for (const chosen of ['Asia/Tokyo', ZURICH]) {
      test(`stays ${chosen} when the visitor has chosen it before the scripts arrive`, async ({
        page
      }) => {
        const release = await holdScripts(page);
        await page.goto('/new', { waitUntil: 'commit' });
        await choose(page, 'Asia/Tok');
        await expect(zone(page)).toHaveValue('Asia/Tokyo');
        if (chosen === ZURICH) await choose(page, 'Europe/Zur');
        await expect(zone(page)).toHaveValue(chosen);
        release();
        await stays(page, chosen);
      });
    }

    test('stays as it is while the visitor uses the field', async ({ page }) => {
      const release = await holdScripts(page);
      await page.goto('/new', { waitUntil: 'commit' });
      await openSettings(page);
      await zone(page).focus();
      release();
      await stays(page, ZURICH);
    });

    test('stays what the browser shows after going back', async ({ page }) => {
      for (const [first, expected] of [
        ['Asia/Tok', 'Asia/Tokyo'],
        ['Europe/Zur', ZURICH]
      ] as const) {
        await page.goto('/new');
        await expect(zone(page)).toHaveValue('America/New_York');
        await choose(page, first);
        await expect(zone(page)).toHaveValue(expected);
        await page.goto('/');
        await page.goBack();
        await stays(page, expected);
      }
    });

    test('stays as it is when a reload brings back what was entered', async ({ page }) => {
      await page.goto('/new');
      await expect(zone(page)).toHaveValue('America/New_York');
      // Some browsers fill in the form again. Chromium does not, so the test does it.
      await page.addInitScript(() => {
        addEventListener('DOMContentLoaded', () => {
          const title = document.querySelector<HTMLInputElement>('[name=title]');
          if (title) title.value = 'Party';
        });
      });
      await page.reload();
      await stays(page, ZURICH);
    });

    test('stays what was sent when the form is rejected', async ({ page }) => {
      await page.goto('/new');
      for (const chosen of ['Asia/Tokyo', ZURICH]) {
        if (!(await zone(page).isVisible())) await openSettings(page);
        await zone(page).selectOption(chosen);
        await page.getByLabel('Title', { exact: true }).fill('Party');
        await page.getByLabel('Your name').fill('Lena');
        const start = page.getByRole('group', { name: 'Start' });
        await start.getByLabel('Date').fill('2020-01-01');
        await start.getByLabel('Time').fill('18:00');
        await page.getByRole('button', { name: 'Show preview' }).click();
        await expect(start.getByLabel('Date')).toHaveAttribute('aria-invalid', 'true');
        await stays(page, chosen);
      }
    });
  });
});

test('an invitation without companions does not ask for them', async ({ page }) => {
  const { invitation } = await createEvent({ maxCompanions: 0 });
  await page.goto(invitation);
  await expect(page.locator('[name=status]').first()).toBeVisible();
  await expect(page.locator('[name^=companion]')).toHaveCount(0);
});

test.describe('a rejected form', () => {
  // A small phone with its keyboard open.
  test.use({ locale: 'en-GB', viewport: { width: 360, height: 400 } });

  /** Browsers check some fields themselves, other programs do not. */
  const send = async (page: Page, name: string) => {
    await page.locator('form[method=POST]:has(input[type=hidden]) input').evaluateAll((inputs) => {
      for (const input of inputs) {
        for (const rule of ['required', 'maxlength', 'min', 'max', 'step']) {
          input.removeAttribute(rule);
        }
      }
    });
    await page.locator('select').evaluateAll((fields) => {
      for (const field of fields) field.removeAttribute('required');
    });
    await page
      .locator('form:has(select)')
      .evaluate((form) => ((form as HTMLFormElement).noValidate = true));
    await page.getByRole('button', { name, exact: true }).click();
  };
  /** Exactly one element asks for the focus. It is visible together with its explanation. */
  const starts = async (page: Page, field: string, problem: string) => {
    const focused = page.locator('*:focus');
    await expect(focused).toHaveAttribute('name', field);
    await expect(page.locator('[autofocus]')).toHaveCount(1);
    // Browsers scroll by whole pixels, so a part of one may be missing.
    await expect(focused).toBeInViewport({ ratio: 0.95 });
    await expect(page.getByText(problem)).toBeInViewport({ ratio: 1 });
    // The scripts do not take the focus away.
    await page.waitForLoadState('networkidle');
    await expect(focused).toHaveAttribute('name', field);
  };

  test('of a new event starts at the first field with a problem', async ({ page }) => {
    const values: Record<string, string> = {
      title: 'Party',
      host_name: 'Lena',
      start_date: dateIn(7),
      start_time: '18:00',
      end_date: '',
      end_time: '',
      location: '',
      address: '',
      description: '',
      max_companions: '3'
    };
    for (const [wrong, field, problem] of [
      [{ title: '', max_companions: '11' }, 'title', 'Enter a title'],
      [{ host_name: '' }, 'host_name', 'Enter your name'],
      [{ start_date: '2020-01-01', location: 'x'.repeat(90) }, 'start_date', 'in the future'],
      [{ start_time: '' }, 'start_time', 'Enter the date and the time of the start'],
      [{ end_date: dateIn(8) }, 'end_time', 'or leave both empty'],
      [{ end_date: dateIn(6), end_time: '10:00' }, 'end_date', 'before the start'],
      [{ location: 'x'.repeat(90) }, 'location', '80 characters'],
      [{ address: 'x'.repeat(501) }, 'address', '500 characters'],
      [{ description: 'x'.repeat(4001) }, 'description', '4000 characters'],
      [{ max_companions: '11' }, 'max_companions', 'Enter a number from 0 to']
    ] as const) {
      await page.goto('/new');
      await page.waitForLoadState('networkidle');
      await expect(page.locator('[autofocus]')).toHaveCount(0);
      const area = page.locator('summary', { hasText: 'Add an end' });
      if (await area.isVisible()) await area.click();
      await page.locator('form:has(select) :is(input, textarea)').evaluateAll((inputs) => {
        for (const input of inputs) input.removeAttribute('maxlength');
      });
      for (const [name, value] of Object.entries({ ...values, ...wrong })) {
        await page.locator(`[name=${name}]`).fill(value);
      }
      await send(page, 'Show preview');
      await starts(page, field, problem);
      // Nothing that was entered gets lost.
      for (const [name, value] of Object.entries({ ...values, ...wrong })) {
        await expect(page.locator(`[name=${name}]`)).toHaveValue(value);
      }
    }
  });

  test('of a guest starts at the first field with a problem', async ({ page }) => {
    const { invitation } = await createEvent({ maxCompanions: 3 });
    const field = (name: string) => page.locator(`[name=${name}]`);
    await page.goto(invitation);
    await field('name').fill('Mia');
    await page.getByLabel('Yes', { exact: true }).check();
    await page.getByRole('button', { name: 'Send response' }).click();
    await expect(page).toHaveURL(/\/reply$/);
    for (const [address, button] of [
      [invitation, 'Send response'],
      [`${invitation}/reply`, 'Change response']
    ] as const) {
      await page.goto(address);
      await expect(page.locator('[autofocus]')).toHaveCount(0);
      await field('name').fill('');
      await send(page, button);
      await starts(page, 'name', 'Enter your name');

      await field('name').fill('Mia');
      await page.getByLabel('Yes', { exact: true }).check();
      await field('companion_adults').fill('2');
      await field('companion_children').fill('2');
      await send(page, button);
      await starts(page, 'companion_children', 'Enter whole numbers');
      // Numbers that make no sense come back as they are.
      for (const wrong of ['1.5', '-1', '1000']) {
        await field('companion_adults').fill(wrong);
        await send(page, button);
        await starts(page, 'companion_adults', 'Enter whole numbers');
        await expect(field('companion_adults')).toHaveValue(wrong);
      }
    }

    // Nothing is chosen on the first visit.
    await page.goto(invitation);
    await field('name').fill('Noah');
    await send(page, 'Send response');
    await starts(page, 'status', 'Choose');
    await expect(page.getByRole('radiogroup')).toHaveAccessibleDescription(/Choose/);
  });
});
