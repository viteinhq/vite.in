import { expect, test } from '@playwright/test';
import { LOCALES, travel } from '../journey.ts';

for (const locale of LOCALES) {
  test(`somebody invites, responds, changes and deletes in ${locale}`, async ({
    browser,
    baseURL,
    javaScriptEnabled
  }) => {
    const gone = await travel(browser, { origin: baseURL ?? '', locale, javaScriptEnabled });
    expect(gone).toHaveLength(5);
  });
}
