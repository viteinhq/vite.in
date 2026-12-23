import { expect, test } from '@playwright/test';
import { BRAND_NAME } from '../../src/lib/brand.ts';

test('the home page shows the brand name', async ({ page, javaScriptEnabled }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));

  await page.goto('/');

  await expect(page).toHaveTitle(BRAND_NAME);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(BRAND_NAME);
  expect(errors).toEqual([]);

  // Proves that the two projects really differ: noscript is only rendered without JavaScript.
  await page.setContent('<noscript>off</noscript>');
  await expect(page.getByText('off')).toBeVisible({ visible: !javaScriptEnabled });
});
