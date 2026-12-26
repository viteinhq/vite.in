import { AxeBuilder } from '@axe-core/playwright';
import { Pool } from 'pg';
import { expect, test, type Page } from '@playwright/test';
import { createEvent, databaseUrl, openGuests, responses } from './event.ts';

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
  await expect(responses(page)).toContainText('Mia Muster');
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

test('host and guest see the lines of a note, and long words wrap', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const { invitation, hostLink } = await createEvent({ locale: 'de' });
  const note = `Wir kommen zu zweit.\nMia bringt Kuchen.\n${'Donaudampfschifffahrt'.repeat(10)}`;
  await page.goto(invitation);
  await page.getByLabel('Dein Name').fill('Mia Muster');
  await page.getByLabel('Ja', { exact: true }).check();
  await page.getByLabel('Notiz').fill(note);
  await page.getByRole('button', { name: 'Antwort senden' }).click();
  for (const isHost of [false, true]) {
    if (isHost) await openGuests(page, hostLink);
    else await page.goto(`${invitation}/reply`);
    const detail = responses(page).locator('.detail');
    // Unlike the content, this is the text as it appears, with its lines.
    expect(await detail.innerText()).toBe(note);
    const { overflow, wide } = await detail.evaluate((element) => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      wide: element.scrollWidth - element.clientWidth
    }));
    expect({ overflow, wide }).toEqual({ overflow: 0, wide: 0 });
  }
});

test('the end of the responses is announced after a form, but not on a visit', async ({ page }) => {
  const { invitation } = await createEvent({ locale: 'de' });
  const fill = async () => {
    await page.getByLabel('Dein Name').fill('Mia Muster');
    await page.getByLabel('Ja', { exact: true }).check();
  };
  const setStart = async (days: number) => {
    const pool = new Pool({ connectionString: databaseUrl() });
    try {
      await pool.query(
        'update event set starts_at = now() + make_interval(days => $1) where public_id = $2',
        [days, invitation.slice('/e/'.length)]
      );
    } finally {
      await pool.end();
    }
  };
  await page.goto(invitation);
  await fill();
  await page.getByRole('button', { name: 'Antwort senden' }).click();
  await expect(responses(page)).toContainText('Mia Muster');

  for (const address of [invitation, `${invitation}/reply`]) {
    await setStart(7);
    await page.goto(address);
    await fill();
    await setStart(-1);
    await page.getByRole('button', { name: /Antwort (senden|ändern)/ }).click();
    const notice = page.getByRole('status');
    await expect(notice).toContainText('Antworten sind nicht mehr möglich.');
    await expect(notice).toBeFocused();

    await page.goto(address);
    await expect(notice).toContainText('Antworten sind nicht mehr möglich.');
    await expect(notice).not.toBeFocused();
    await expect(notice).not.toHaveAttribute('tabindex');
  }
});
