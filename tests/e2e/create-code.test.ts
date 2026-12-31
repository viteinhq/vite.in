import { AxeBuilder } from '@axe-core/playwright';
import { expect, test as base, type Page } from '@playwright/test';
import { PROJECT_URL } from '#lib/brand.ts';
import { openAccessCode } from '#lib/server/access-code.ts';
import { CREATE_COOKIE, CREATE_PURPOSE } from '#lib/server/create-access.ts';
import { freePort, startApp } from '../app.ts';
import { createEvent, databaseUrl, reveal } from './event.ts';
import { findOverflow } from './overflow.ts';

/** The code only exists in this test. */
const CODE = 'ein erfundener Code';
const DAY = 24 * 60 * 60 * 1000;
const EVENT = {
  title: 'Waldfest',
  host_name: 'Lena Muster',
  start_date: new Date(Date.now() + 20 * DAY).toISOString().slice(0, 10),
  start_time: '18:00',
  location: 'Waldhütte',
  address: 'Musterweg 1\n8000 Zürich',
  description: 'Mit Kuchen.\n\nUnd "Tee" & <b>Musik</b>.',
  max_companions: '3',
  rsvp_date: new Date(Date.now() + 10 * DAY).toISOString().slice(0, 10)
};

/** An instance that needs the code, beside the one that all other tests use. */
const test = base.extend<object, { instance: string }>({
  instance: [
    // Playwright requires this pattern.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const port = await freePort();
      const origin = `http://localhost:${port}`;
      const app = startApp({
        ...{ ORIGIN: origin, PORT: String(port), DATABASE_URL: databaseUrl() },
        ...{ CREATE_CODE: CODE, OPERATOR_CONTACT: 'Kim Muster <kim@example.com>' },
        POWERED_BY: 'off'
      });
      try {
        await app.listening;
        await use(origin);
        expect(app.output()).not.toContain(CODE);
      } finally {
        await app.stop();
      }
    },
    { scope: 'worker', timeout: 60_000 }
  ]
});
test.use({ locale: 'de-CH', timezoneId: 'Europe/Zurich' });

const hasScripts = () => test.info().project.use.javaScriptEnabled !== false;
const settle = async (page: Page) => {
  if (hasScripts()) await expect(page.locator('#svelte-announcer')).toHaveCount(1);
};
const codeField = (page: Page) => page.getByLabel('Zugangscode');
const next = (page: Page) => page.getByRole('button', { name: 'Weiter' }).click();
const showPreview = (page: Page) => page.getByRole('button', { name: 'Vorschau ansehen' }).click();
const fill = async (page: Page) => {
  for (const [name, value] of Object.entries(EVENT)) {
    await reveal(page, name);
    await page.locator(`[name=${name}]`).fill(value);
  }
};
const keepsEverything = async (page: Page) => {
  for (const [name, value] of Object.entries(EVENT)) {
    await expect(page.locator(`[name=${name}]`)).toHaveValue(value);
  }
};

test('somebody enters the code, creates an invitation and publishes it', async ({
  page,
  instance
}) => {
  const addresses: string[] = [];
  page.on('request', (request) => addresses.push(request.url()));
  await page.goto(instance);
  await page.getByRole('link', { name: 'Einladung erstellen' }).click();
  await expect(page.getByText('Deine Gäste brauchen ihn nie.')).toBeVisible();
  await expect(page.getByText('Den Code erhältst du bei Kim Muster.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'kim@example.com' })).toHaveAttribute(
    'href',
    'mailto:kim@example.com'
  );
  await expect(page.locator('[name=title]')).toHaveCount(0);

  await codeField(page).fill('ein falscher Code');
  await next(page);
  await expect(codeField(page)).toHaveAccessibleDescription(/Das ist nicht der Zugangscode/);
  await expect(codeField(page)).toBeFocused();
  await expect(codeField(page)).toHaveValue('');
  await codeField(page).fill(CODE);
  await next(page);

  await expect(page.locator('[name=title]')).toHaveValue('');
  await expect(codeField(page)).toHaveCount(0);
  await settle(page);
  await fill(page);
  await showPreview(page);
  await expect(page).toHaveURL(/\/host\/preview$/);
  await page.getByRole('button', { name: 'Veröffentlichen' }).click();
  await expect(page).toHaveURL(/\/host$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(EVENT.title);

  // Another form on the same device asks for nothing.
  await page.goto(`${instance}/new`);
  await expect(page.locator('[name=title]')).toBeVisible();
  const written = addresses.map((address) => decodeURIComponent(address.replaceAll('+', ' ')));
  expect(written.filter((address) => /Code/.test(address))).toEqual([]);
});

test('access that ends while somebody fills in the form loses nothing', async ({
  page,
  context,
  instance
}) => {
  const short = await openAccessCode({ purpose: CREATE_PURPOSE, code: CODE, lifetime: 4_000 });
  await context.addCookies([{ name: CREATE_COOKIE, value: short.prove().value, url: instance }]);
  const end = Date.now() + 4_000;
  await page.goto(`${instance}/new`);
  await settle(page);
  await fill(page);
  await page.waitForTimeout(Math.max(0, end - Date.now()) + 100);
  await showPreview(page);

  await expect(codeField(page)).toBeFocused();
  await expect(codeField(page)).toHaveAccessibleDescription(
    /Alles andere im Formular ist noch da.*Zum Erstellen braucht es den Zugangscode/
  );
  await expect(codeField(page)).toBeInViewport();
  await keepsEverything(page);
  await codeField(page).fill('ein falscher Code');
  await showPreview(page);
  await expect(codeField(page)).toHaveAccessibleDescription(/Das ist nicht der Zugangscode/);
  await expect(codeField(page)).toHaveValue('');
  await keepsEverything(page);

  await codeField(page).fill(CODE);
  await showPreview(page);
  await expect(page).toHaveURL(/\/host\/preview$/);
  await expect(page.locator('article')).toContainText(EVENT.title);
});

test('the note about the project is on no page when the operator turns it off', async ({
  page,
  instance
}) => {
  const { invitation, hostLink } = await createEvent({ status: 'draft' });
  const project = page.locator(`a[href="${PROJECT_URL}"]`);
  await page.goto(instance + hostLink);
  await expect(page.locator('article')).toBeVisible();
  await expect(project).toHaveCount(0);
  await page.getByRole('link', { name: 'Bearbeiten' }).click();
  await settle(page);
  if (hasScripts()) {
    await expect(page.locator('.live article')).toBeVisible();
    await expect(page.locator('.live article')).toContainText('This is where your guests respond');
  }
  await expect(project).toHaveCount(0);
  await page.goBack();
  await page.getByRole('button', { name: 'Veröffentlichen' }).click();
  await page.goto(instance + invitation);
  await expect(page.locator('article form')).toBeVisible();
  await expect(project).toHaveCount(0);
});

test('reading about privacy keeps a form that is half filled in', async ({ page, context }) => {
  const { invitation, hostLink } = await createEvent({ locale: 'de-CH' });
  await page.goto(invitation);
  await settle(page);
  await page.getByLabel('Dein Name').fill('Mia');
  const opened = context.waitForEvent('page');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Datenschutz' }).click();
  const privacy = await opened;
  await expect(privacy).toHaveURL('/privacy');
  await expect(privacy.getByRole('heading', { level: 1 })).toHaveText('Datenschutz');
  await expect(page.getByLabel('Dein Name')).toHaveValue('Mia');

  // On paper, there is no link.
  await page.goto(hostLink);
  await page.goto(`${invitation}/host/print/card`);
  await expect(page.getByRole('contentinfo')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('contentinfo')).toBeHidden();
});

/** The new pages, and those that look different with the code. */
async function forEachPage(page: Page, instance: string, check: (name: string) => Promise<void>) {
  await page.goto(`${instance}/privacy`);
  await check('privacy');
  await page.goto('/privacy');
  await check('privacy without a contact');
  await page.goto(`${instance}/new`);
  await check('code');
  await codeField(page).fill('ein falscher Code');
  await next(page);
  await expect(codeField(page)).toHaveAttribute('aria-invalid', 'true');
  await check('wrong code');
  await codeField(page).fill(CODE);
  await next(page);
  await expect(page.locator('[name=title]')).toBeVisible();
  await settle(page);
  await fill(page);
  await page.context().clearCookies();
  await showPreview(page);
  await expect(codeField(page)).toBeVisible();
  await check('form with code');
}

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [360, 1280]) {
    test(`the pages have no known problem in ${colorScheme} mode, ${width} pixels wide`, async ({
      page,
      instance
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await forEachPage(page, instance, async (name) => {
        const small = await page
          .locator('a, button, input:not([type=hidden])')
          .evaluateAll((controls) =>
            controls
              .filter((control) => control.checkVisibility())
              .filter((control) => !control.closest('.live, fieldset'))
              .map((control) => ({
                box: control.getBoundingClientRect(),
                html: control.outerHTML
              }))
              .filter(({ box }) => box.width < 44 || box.height < 44)
              .map(({ html }) => html)
          );
        expect(small, name).toEqual([]);
        if (hasScripts()) {
          const { violations } = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
            .analyze();
          expect(
            violations.map(({ id }) => id),
            name
          ).toEqual([]);
          expect(await findOverflow(page), name).toEqual([]);
          expect(await findOverflow(page, '200%'), name).toEqual([]);
          await findOverflow(page);
        }
      });
    });
  }
}
