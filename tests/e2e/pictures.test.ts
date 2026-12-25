import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import type { NewEvent } from '#lib/server/db/events.ts';
import { THEMES } from '../../src/lib/ui/themes.ts';
import { heic, photo, tooLarge } from '../pictures.ts';
import DE from '../../messages/de-CH.json' with { type: 'json' };
import EN from '../../messages/en-GB.json' with { type: 'json' };
import { createEvent, start } from './event.ts';
import { findOverflow } from './overflow.ts';

test.describe.configure({ mode: 'parallel' });

const hasScripts = () => test.info().project.use.javaScriptEnabled !== false;
const settle = async (page: Page) => {
  if (hasScripts()) await expect(page.locator('#svelte-announcer')).toHaveCount(1);
};
const fileField = (page: Page) => page.locator('input[type=file]');
const picture = (page: Page) => page.locator('.picture img');
const choose = async (page: Page, buffer: Buffer) => {
  await fileField(page).setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer });
};
/** Sends the form of the page and waits for the page that follows. */
const submit = async (page: Page, name: string) => {
  const answer = page.waitForResponse((response) => response.request().method() === 'POST');
  await page.getByRole('button', { name, exact: true }).click();
  await answer;
  await page.waitForLoadState('load');
  await settle(page);
};
/** Opens the page for the picture as the host of a new event. */
const open = async (page: Page, values: Partial<NewEvent> = {}) => {
  const event = await createEvent({ theme: 'plakat', ...values });
  await page.goto(event.hostLink);
  await page.goto(`${event.invitation}/host/image`);
  await settle(page);
  return event;
};
const isLoaded = (page: Page) =>
  expect
    .poll(() => picture(page).evaluate((image) => (image as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);

const LANGUAGES = {
  'de-CH': {
    ...{ link: 'Eigenes Bild', upload: 'Bild hochladen', save: 'Speichern' },
    ...{ remove: 'Bild entfernen', alt: 'Bildbeschreibung (freiwillig)', bottom: 'Unten' },
    ...{ shown: 'So sehen deine Gäste das Bild.', back: 'Zur Vorschau', heic: 'Format HEIC' },
    ...{ none: 'Die Einladung hat noch kein eigenes Bild.', large: 'höchstens 10 MB' },
    ...{ lost: 'Verbindung ist abgebrochen', away: DE.not_found_title },
    closed: 'nur noch entfernen'
  },
  'en-GB': {
    ...{ link: 'Your own picture', upload: 'Upload picture', save: 'Save' },
    ...{ remove: 'Remove picture', alt: 'Description of the picture (optional)', bottom: 'Bottom' },
    ...{ shown: 'This is how your guests see the picture.', back: 'To the preview' },
    ...{ heic: 'HEIC format', none: 'The invitation has no picture of your own yet.' },
    ...{ large: 'at most 10 MB', closed: 'only removed' },
    ...{ lost: 'connection was lost', away: EN.not_found_title }
  }
};

for (const [locale, text] of Object.entries(LANGUAGES)) {
  test.describe(locale, () => {
    test.use({ locale, viewport: { width: 360, height: 740 } });

    test('a host uploads, changes and removes a picture, and guests see it', async ({ page }) => {
      const { invitation, hostLink } = await createEvent({ theme: 'plakat', status: 'draft' });
      await page.goto(hostLink);
      await page.getByRole('link', { name: text.link }).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(text.link);
      await expect(page.getByText(text.none)).toBeVisible();
      await settle(page);
      // With JPEG in the first place, Safari turns photos in the format HEIC into it.
      const types = 'image/jpeg,image/png,image/webp';
      await expect(fileField(page)).toHaveAttribute('accept', types);

      await choose(page, await photo());
      await page.getByLabel(text.alt).fill('Lena with a cake');
      await submit(page, text.upload);
      // The host lands at the result, and hears it.
      await expect(page.locator('#picture')).toBeFocused();
      await expect(page.locator('#picture')).toBeInViewport();
      await expect(page.getByText(text.shown)).toBeVisible();
      await expect(page.getByRole('img', { name: 'Lena with a cake' })).toBeVisible();
      await isLoaded(page);

      const before = await picture(page).getAttribute('src');
      await page.getByLabel(text.alt).fill('Lena');
      await page.getByRole('radio', { name: text.bottom }).check();
      await submit(page, text.save);
      await expect(page.getByRole('img', { name: 'Lena', exact: true })).toHaveClass(/bottom/);
      // Without another file, it is still the same picture.
      expect(await picture(page).getAttribute('src')).toBe(before);
      await expect(page.getByRole('radio', { name: text.bottom })).toBeChecked();

      await page.getByRole('link', { name: text.back }).click();
      await expect(page).toHaveURL(/\/host\/preview$/);
      await expect(page.getByRole('img', { name: 'Lena', exact: true })).toBeVisible();
      await page.goto(`${invitation}/host/image`);
      await submit(page, text.remove);
      await expect(page.locator('#picture')).toBeFocused();
      await expect(page.getByText(text.none)).toBeVisible();
      await expect(picture(page)).toHaveCount(0);
    });

    test('a file that does not work is explained at its field', async ({ page }) => {
      await open(page);
      await page.getByLabel(text.alt).fill('Lena');
      await choose(page, heic());
      await submit(page, text.upload);
      await expect(fileField(page)).toBeFocused();
      await expect(fileField(page)).toHaveAccessibleDescription(new RegExp(text.heic));
      await expect(page.getByLabel(text.alt)).toHaveValue('Lena');

      await choose(page, await tooLarge());
      if (hasScripts()) {
        // The browser says it at once, and nothing is sent.
        const message = () =>
          fileField(page).evaluate((field) => (field as HTMLInputElement).validationMessage);
        expect(await message()).toContain(text.large);
        await choose(page, await photo());
        expect(await message()).toBe('');
      } else {
        await submit(page, text.upload);
        await expect(fileField(page)).toBeFocused();
        await expect(fileField(page)).toHaveAccessibleDescription(new RegExp(text.large));
        await choose(page, await photo());
      }
      await submit(page, text.upload);
      await expect(picture(page)).toBeVisible();
    });

    test('what the host has entered stays when the picture was replaced elsewhere', async ({
      page,
      context
    }) => {
      const { invitation } = await open(page);
      await choose(page, await photo());
      await submit(page, text.upload);
      await expect(picture(page)).toBeVisible();
      const other = await context.newPage();
      await other.goto(`${invitation}/host/image`);
      await settle(other);
      await choose(other, await photo());
      await submit(other, text.save);
      await expect(other.locator('#picture')).toBeFocused();
      const current = await picture(other).getAttribute('src');

      await page.getByLabel(text.alt).fill('Lena');
      await page.getByRole('radio', { name: text.bottom }).check();
      await submit(page, text.save);
      await expect(page.getByRole('alert')).toBeFocused();
      await expect(page.getByLabel(text.alt)).toHaveValue('Lena');
      await expect(page.getByRole('radio', { name: text.bottom })).toBeChecked();
      // The page shows the present picture, and the next try changes that one.
      await expect(picture(page)).toHaveAttribute('src', current ?? '');
      await submit(page, text.save);
      await expect(page.getByRole('img', { name: 'Lena', exact: true })).toHaveClass(/bottom/);
      await expect(page.getByRole('alert')).toHaveCount(0);
    });

    test('with scripts, everything stays when the server has not read the form', async ({
      page
    }) => {
      test.skip(!hasScripts(), 'Without scripts, the browser forgets it with the page');
      await open(page);
      await choose(page, heic());
      await page.getByLabel(text.alt).fill('Before');
      await submit(page, text.upload);
      await expect(fileField(page)).toHaveAccessibleDescription(new RegExp(text.heic));

      await choose(page, await photo());
      await page.getByLabel(text.alt).fill('Lena');
      await page.getByRole('radio', { name: text.bottom }).check();
      // Larger than the server accepts, as with a limit that the page does not know.
      await page.route('**/host/image?/upload', async (route) => {
        const headers = { ...route.request().headers(), 'content-length': '' };
        await route.continue({ headers, postData: Buffer.alloc(11 * 1024 * 1024) });
      });
      await submit(page, text.upload);
      await expect(fileField(page)).toBeFocused();
      await expect(fileField(page)).toHaveAccessibleDescription(new RegExp(text.large));
      await expect(page.getByLabel(text.alt)).toHaveValue('Lena');
      await expect(page.getByRole('radio', { name: text.bottom })).toBeChecked();
      await page.unroute('**/host/image?/upload');

      // The file is still chosen, too.
      await submit(page, text.upload);
      await expect(page.getByRole('img', { name: 'Lena', exact: true })).toHaveClass(/bottom/);
      expect(await fileField(page).evaluate((field: HTMLInputElement) => field.value)).toBe('');
    });

    test('with scripts, everything stays when the app gives no answer', async ({ page }) => {
      test.skip(!hasScripts(), 'Without scripts, the browser shows a page of its own');
      await open(page);
      await choose(page, await photo());
      await page.getByLabel(text.alt).fill('Lena');
      await page.getByRole('radio', { name: text.bottom }).check();
      const answers = [
        [text.lost, (route: Route) => route.abort('connectionreset')],
        // What a proxy says without asking the app.
        ...([502, 429, 403, 413] as const).map(
          (status) =>
            [
              status === 413 ? text.large : text.lost,
              (route: Route) =>
                route.fulfill({ status, contentType: 'text/html', body: `<h1>${status}</h1>` })
            ] as const
        )
      ] as const;
      for (const [problem, answer] of answers) {
        await page.route('**/host/image?/upload', answer);
        await page.getByRole('button', { name: text.upload }).click();
        await expect(fileField(page)).toBeFocused();
        await expect(fileField(page)).toHaveAccessibleDescription(new RegExp(problem));
        await expect(page.getByLabel(text.alt)).toHaveValue('Lena');
        await expect(page.getByRole('radio', { name: text.bottom })).toBeChecked();
        await page.unroute('**/host/image?/upload');
        await page.locator('h1').click();
      }
      await submit(page, text.upload);
      await expect(page.getByRole('img', { name: 'Lena', exact: true })).toHaveClass(/bottom/);
    });

    test('with scripts, a form that is on its way is not sent again', async ({ page }) => {
      test.skip(!hasScripts(), 'Without scripts, the browser takes care of it');
      await open(page);
      await choose(page, await photo());
      let requests = 0;
      let answer = () => {};
      const answered = new Promise<void>((resolve) => (answer = resolve));
      await page.route('**/host/image?/upload', async (route) => {
        requests += 1;
        await answered;
        await route.continue();
      });
      const button = page.locator('form.upload button');
      await button.click();
      // Says so, and does nothing.
      await expect(button).toHaveAttribute('aria-disabled', 'true');
      await button.click({ force: true });
      // Without the button, such as from an extension of the browser.
      await page.locator('form.upload').evaluate((form: HTMLFormElement) => form.requestSubmit());
      await expect.poll(() => requests).toBe(1);
      answer();
      await expect(picture(page)).toBeVisible();
      expect(requests).toBe(1);
    });

    test('an answer of the app that is an error shows its page', async ({ page, context }) => {
      await open(page);
      await choose(page, await photo());
      // As if the link of the host were no longer valid.
      await context.clearCookies();
      await submit(page, text.upload);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(text.away);
      await expect(fileField(page)).toHaveCount(0);
      if (!hasScripts()) return;
      await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
      await open(page);
      await choose(page, await photo());
      await page.route('**/host/image?/upload', (route) =>
        route.fulfill({
          ...{ status: 500, contentType: 'application/json' },
          body: JSON.stringify({ type: 'error', error: { status: 500, message: 'Internal Error' } })
        })
      );
      await submit(page, text.upload);
      await expect(fileField(page)).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    });

    test('after the start, a picture can only be removed', async ({ page }) => {
      const own = await open(page);
      await choose(page, await photo());
      await submit(page, text.upload);
      await start(own.invitation);
      await page.goto(`${own.invitation}/host`);
      await page.getByRole('link', { name: text.link }).click();
      await expect(page.getByText(text.closed)).toBeVisible();
      await expect(fileField(page)).toHaveCount(0);
      await settle(page);
      await submit(page, text.remove);
      await expect(picture(page)).toHaveCount(0);
      // There is nothing left to do, so no link leads here any more.
      await page.goto(`${own.invitation}/host`);
      await expect(page.getByRole('link', { name: text.link })).toHaveCount(0);
    });

    for (const colorScheme of ['light', 'dark'] as const) {
      test(`the page has no accessibility problems and fits, ${colorScheme}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await open(page, { theme: 'papiergarten' });
        const check = async () => {
          for (const [width, fontSize] of [
            [320, '200%'],
            [320, '100%'],
            [360, '100%'],
            [360, '200%'],
            [1280, '100%']
          ] as const) {
            await page.setViewportSize({ width, height: 740 });
            expect(await findOverflow(page, fontSize), `${width}, ${fontSize}`).toEqual([]);
          }
          if (!hasScripts()) return;
          await findOverflow(page, '100%');
          expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        };
        await check();
        await choose(page, heic());
        await submit(page, text.upload);
        await check();
        await choose(page, await photo());
        await submit(page, text.upload);
        await expect(picture(page)).toBeVisible();
        await check();
      });
    }
  });
}

test.describe('an invitation with a picture', () => {
  test.use({ locale: 'en-GB', viewport: { width: 360, height: 740 }, reducedMotion: 'reduce' });

  for (const theme of THEMES) {
    test(`keeps its place in ${theme}, whatever its size is`, async ({ page }) => {
      const { invitation } = await open(page, { theme });
      const sizes: string[] = [];
      for (const [width, height] of [
        [1500, 700],
        [700, 1500],
        [90, 60]
      ] as const) {
        await page.goto(`${invitation}/host/image`);
        await settle(page);
        await choose(page, await photo(width, height));
        await submit(page, sizes.length === 0 ? 'Upload picture' : 'Save');
        await page.goto(invitation);
        await isLoaded(page);
        const box = await picture(page).boundingBox();
        sizes.push(`${box?.width.toFixed()} ${box?.height.toFixed()}`);
        for (const [viewport, fontSize] of [
          [320, '200%'],
          [320, '100%'],
          [360, '100%'],
          [1280, '100%']
        ] as const) {
          await page.setViewportSize({ width: viewport, height: 740 });
          expect(await findOverflow(page, fontSize), `${viewport}, ${fontSize}`).toEqual([]);
          const parts = await page
            .locator('.title, .picture, .facts, .host')
            .evaluateAll((elements) =>
              elements.map((element) => {
                const { top, bottom } = element.getBoundingClientRect();
                return { name: element.classList.item(0), top, bottom };
              })
            );
          expect(parts.some(({ name }) => name === 'picture')).toBe(true);
          const sorted = parts.toSorted((a, b) => a.top - b.top);
          for (const [index, part] of sorted.entries()) {
            const next = sorted[index + 1];
            if (next)
              expect(next.top, `${part.name}, ${next.name}`).toBeGreaterThanOrEqual(
                part.bottom - 1
              );
          }
        }
        await page.setViewportSize({ width: 360, height: 740 });
      }
      expect(new Set(sizes).size).toBe(1);

      // The same place without the picture, so nothing moves when it arrives late.
      await page.route('**/image/**', (route) => route.abort());
      await page.reload();
      const box = await picture(page).boundingBox();
      expect(`${box?.width.toFixed()} ${box?.height.toFixed()}`).toBe(sizes[0]);
      await page.unroute('**/image/**');
      if (hasScripts()) {
        await page.reload();
        await settle(page);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      }
    });
  }

  test('shows the part that the host has chosen, as decoration without a text', async ({
    page
  }) => {
    const { invitation } = await open(page);
    await choose(page, await photo(400, 900));
    await submit(page, 'Upload picture');
    for (const [name, position] of [
      ['Top', '50% 0%'],
      ['Middle', '50% 50%'],
      ['Bottom', '50% 100%']
    ] as const) {
      await page.goto(`${invitation}/host/image`);
      await settle(page);
      await page.getByRole('radio', { name }).check();
      await submit(page, 'Save');
      await page.goto(invitation);
      await expect(picture(page)).toHaveCSS('object-position', position);
      await expect(picture(page)).toHaveCSS('object-fit', 'cover');
    }
    await expect(picture(page)).toHaveAttribute('alt', '');
    await expect(page.getByRole('img')).toHaveCount(0);
    const srcset = (await picture(page).getAttribute('srcset')) ?? '';
    expect(srcset.split(', ').map((entry) => entry.split(' ')[1])).toEqual(['1600w', '800w']);
  });

  test('has no trace of one without it', async ({ page }) => {
    const { invitation } = await createEvent({ theme: 'plakat' });
    await page.goto(invitation);
    await expect(page.locator('.picture')).toHaveCount(0);
  });
});
