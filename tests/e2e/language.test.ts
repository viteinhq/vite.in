import { expect, test, type Page } from '@playwright/test';

const showsLanguage = async (page: Page, lang: string, label: string, pressed: string) => {
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  const form = page.getByRole('form', { name: label });
  await expect(form.getByRole('button', { pressed: true })).toHaveText(pressed);
};
const showsGerman = (page: Page) => showsLanguage(page, 'de-CH', 'Sprache', 'Deutsch');
const showsEnglish = (page: Page) => showsLanguage(page, 'en-GB', 'Language', 'English');

for (const [locale, shows] of [
  ['de-AT', showsGerman],
  ['en-US', showsEnglish],
  ['fr-CH', showsEnglish]
] as const) {
  test.describe(`a browser in ${locale}`, () => {
    test.use({ locale });

    test('decides about the language of the first visit', async ({ page }) => {
      await page.goto('/');
      await shows(page);
    });
  });
}

test.describe('an English browser', () => {
  test.use({ locale: 'en-US' });

  test('keeps the chosen language for the next visit', async ({ page, context }) => {
    await page.goto('/?a=b');
    await showsEnglish(page);
    await page.getByRole('button', { name: 'Deutsch' }).click();
    await showsGerman(page);
    await expect(page).toHaveURL('/?a=b');

    await page.close();
    const next = await context.newPage();
    await next.goto('/');
    await showsGerman(next);
    // Not a session cookie, which would be gone after closing the browser.
    const [cookie] = await context.cookies();
    expect(cookie?.expires).toBeGreaterThan(Date.now() / 1000 + 300 * 24 * 60 * 60);
  });

  test('keeps the language on a page that does not exist', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Deutsch' }).click();
    await showsGerman(page);
    expect((await page.goto('/nothing'))?.status()).toBe(404);
    await showsGerman(page);
  });
});
