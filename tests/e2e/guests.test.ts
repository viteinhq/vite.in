import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createEvent } from './event.ts';

// The pages of 0.4 with the components of 0.5.

test.use({ locale: 'de-CH' });

/** Opens every kind of page once, with invented data. */
async function forEachPage(page: Page, check: (name: string) => Promise<void>) {
  const { invitation, hostLink } = await createEvent({
    locale: 'de',
    title: 'Sommerfest im Donaudampfschifffahrtsgesellschaftsgarten von Lena und Amir'
  });
  const send = async (name: string, note = '') => {
    await page.getByLabel('Dein Name').fill(name);
    await page.getByLabel('Vielleicht').check();
    await page.getByLabel('Notiz').fill(note);
    await page.getByRole('button', { name: /Antwort (senden|ändern)/ }).click();
  };
  await page.goto(hostLink);
  await check('host without responses');
  await page.goto(invitation);
  await check('invitation');
  const token = await page.locator('input[name=token]').inputValue();
  await send(' ');
  await expect(page.getByLabel('Dein Name')).toHaveAttribute('aria-invalid', 'true');
  await check('rejected');
  await send('Mia Muster', 'Ich bringe Kuchen. '.repeat(20));
  await expect(page.getByRole('listitem')).toContainText('Mia Muster');
  await check('reply');
  await page.goto(invitation);
  await page.locator('input[name=token]').evaluate((field, value) => {
    (field as HTMLInputElement).value = value;
  }, token);
  await send('Noah Beispiel');
  await expect(page.getByRole('status')).toBeFocused();
  await check('used');
  await page.goto(hostLink);
  await check('host');
  await page.goto('/h/unknown');
  await expect(page.getByRole('heading')).toHaveText('Seite nicht gefunden');
  await check('not found');
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the pages of guests and hosts have no known problem in ${colorScheme} mode`, async ({
    page,
    javaScriptEnabled
  }) => {
    test.skip(!javaScriptEnabled, 'axe needs JavaScript');
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await forEachPage(page, async (name) => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(
        violations.map(({ id }) => id),
        name
      ).toEqual([]);
    });
  });
}

test('the pages of guests and hosts fit on a small phone, with controls large enough', async ({
  page
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await forEachPage(page, async (name) => {
    const { overflow, small } = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      small: [...document.querySelectorAll('button, input:not([type=hidden]), textarea')].filter(
        (element) => {
          const { width, height } = element.getBoundingClientRect();
          return width < 44 || height < 44;
        }
      ).length
    }));
    expect({ name, overflow, small }).toEqual({ name, overflow: 0, small: 0 });
  });
});

test('errors look the same for every reason, with their status', async ({ page }) => {
  await page.goto('/h/unknown');
  await expect(page.locator('main').getByText('404', { exact: true })).toBeVisible();
  const unknown = await page.locator('main').innerText();
  for (const address of ['/r/unknown', '/e/unknown', '/e/unknown/host', '/nothing']) {
    await page.goto(address);
    expect(await page.locator('main').innerText()).toBe(unknown);
  }
});
