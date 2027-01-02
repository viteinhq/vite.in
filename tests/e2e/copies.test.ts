import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { change, createEvent, reveal, start } from './event.ts';
import { findOverflow } from './overflow.ts';

// Package 2.6: a host makes a new draft out of an event. Every test runs with and without JavaScript.

const LONG = 'Donaudampfschifffahrtsgesellschaft';
const DAY = 24 * 60 * 60 * 1000;
const dateIn = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
const hasScripts = () => test.info().project.use.javaScriptEnabled !== false;
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });

/** Adds a list past the preview. */
async function expectPeople(page: Page, invitation: string, text: string) {
  await page.goto(`${invitation}/host/expected/add`);
  await page.locator('textarea[name=list]').fill(text);
  await page.locator('main form[action*="?/preview"] button').first().click();
  await page.locator('main form[action*="?/save"] button').first().click();
  await page.waitForURL(/\/host\/expected$/);
}
const createParty = () =>
  createEvent({
    ...{ title: 'Ladinas Geburtstag', locale: 'de-CH', theme: 'plakat', highlight: '40' },
    ...{ startsAt: new Date('2099-06-12T16:00:00Z'), rsvpDate: '2099-06-01', silenceMeans: 'no' }
  });

test.use({ locale: 'de-CH' });

test('a host celebrates again next year, with the same guests', async ({ page }) => {
  const party = await createParty();
  await page.goto(party.hostLink);
  await expectPeople(page, party.invitation, 'Anna Müller + Beat Müller\nCem Kaya');
  await page.goto(`${party.invitation}/host`);
  await link(page, 'Als Vorlage verwenden').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Als Vorlage verwenden');
  await expect(page.locator('[name=start_time]')).toHaveValue('18:00');
  await expect(page.locator('[name=start_date]')).toHaveValue('');
  const guests = page.getByRole('checkbox', { name: '3 Namen übernehmen' });
  await expect(guests).not.toBeChecked();

  // Too late, and nothing is lost.
  await page.locator('[name=start_date]').fill(dateIn(900));
  await guests.check();
  await button(page, 'Neuen Entwurf erstellen').click();
  await expect(page.locator('[name=start_date]')).toBeFocused();
  await expect(page.locator('[name=start_date]')).toHaveAccessibleDescription(
    /höchstens zwei Jahre/
  );
  await expect(guests).toBeChecked();
  await page.locator('[name=start_date]').fill(dateIn(300));
  await button(page, 'Neuen Entwurf erstellen').click();

  await page.waitForURL(/\/host\/edit$/);
  expect(page.url()).not.toContain(party.invitation);
  const copy = new URL(page.url()).pathname.replace('/host/edit', '');
  const notice = page.locator('.notice').filter({ hasText: 'Dein neuer Entwurf ist da.' });
  await expect(notice).toBeFocused();
  await expect(notice).toContainText('Prüfe Titel, Blickfang und Beschreibung');
  await expect(notice).toContainText('Jetzt steht das wieder auf «bleibt offen»');
  await expect(notice).toContainText(/Der Entwurf wird am \S+, \d+\. \S+ \d{4} gelöscht/);
  await expect(page.locator('[name=title]')).toHaveValue('Ladinas Geburtstag');
  await expect(page.locator('[name=highlight]')).toHaveValue('40');
  await expect(page.locator('[name=start_date]')).toHaveValue(dateIn(300));
  await reveal(page, 'silence_means');
  await expect(page.locator('[name=silence_means]')).toHaveValue('open');
  await expect(page.locator('[name=rsvp_date]')).toHaveValue('');

  await page.reload();
  await expect(page.locator('[name=title]')).toBeVisible();
  await expect(notice).toHaveCount(0);
  await page.locator('[name=highlight]').fill('41');
  await button(page, 'Vorschau ansehen').click();
  await page.waitForURL(/\/host\/preview$/);
  await button(page, 'Veröffentlichen').click();
  await page.waitForURL(/\/host$/);
  await page.goto(`${copy}/host/expected`);
  await expect(page.getByText('Anna Müller, Beat Müller')).toBeVisible();
  // The event before is still there.
  await page.goto(`${party.invitation}/host`);
  await expect(page.getByText('Freitag, 12. Juni 2099', { exact: true })).toBeVisible();
});

test('after the event, a host downloads the list or makes a new draft', async ({ page }) => {
  const party = await createParty();
  await page.goto(party.hostLink);
  await expectPeople(page, party.invitation, 'Anna Müller');
  await start(party.invitation);
  await page.goto(`${party.invitation}/host`);
  const notice = page.locator('.notice').filter({ hasText: 'Feierst du wieder?' });
  await expect(notice).toBeVisible();
  const download = page.waitForEvent('download');
  await notice.getByRole('link', { name: 'Gästeliste herunterladen' }).click();
  expect((await download).suggestedFilename()).toBe('erwartete-gaeste.txt');
  await notice.getByRole('link', { name: 'Als Vorlage verwenden' }).click();
  await expect(page).toHaveURL(/\/host\/copy$/);
});

/** Opens each state once, with long texts. */
async function forEachState(page: Page, check: (name: string) => Promise<void>) {
  const party = await createEvent({
    ...{ title: `${LONG} ${LONG}`, timezone: 'America/Argentina/ComodRivadavia' },
    ...{ rsvpDate: dateIn(3), silenceMeans: 'no' }
  });
  await page.goto(party.hostLink);
  await expectPeople(page, party.invitation, `${LONG.repeat(2)} + Ada`);
  await page.goto(`${party.invitation}/host/copy`);
  await check('with a list');
  await page.locator('[name=start_date]').fill('2020-01-01');
  await page.locator('main form button').click();
  await expect(page.locator('[name=start_date]')).toBeFocused();
  await check('with an error');
  await page.locator('[name=start_date]').fill(dateIn(300));
  await page.locator('main form button').click();
  await page.waitForURL(/\/host\/edit$/);
  await expect(page.locator('.notice').first()).toBeVisible();
  if (hasScripts()) await expect(page.locator('#svelte-announcer')).toHaveCount(1);
  await check('the copy');
  await change(party.invitation, { startsAt: new Date(Date.now() - DAY) });
  await page.goto(`${party.invitation}/host`);
  if (hasScripts()) await expect(page.locator('#svelte-announcer')).toHaveCount(1);
  await expect(page.getByText('Feierst du wieder?')).toBeVisible();
  await check('after the event');
}

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [360, 1280]) {
    test(`the pages have no known problem in ${colorScheme} mode, ${width} pixels wide`, async ({
      page
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await forEachState(page, async (name) => {
        const small = await page
          .locator('main :is(a, button, input:not([type=hidden]))')
          .evaluateAll((controls) =>
            controls
              .filter((control) => control.checkVisibility() && !control.closest('.live, fieldset'))
              .map((control) => ({ box: control.getBoundingClientRect(), html: control.outerHTML }))
              .filter(({ box }) => box.width < 44 || box.height < 44)
              .map(({ html }) => html)
          );
        expect(small, name).toEqual([]);
        if (!hasScripts()) return;
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        expect(
          violations.map(({ id }) => id),
          name
        ).toEqual([]);
        for (const size of ['200%', '100%']) {
          // A long title scrolls inside of its field, as in every browser.
          const wide = (await findOverflow(page, size)).filter((it) => !it.startsWith('<input'));
          expect(wide, `${name} at ${size}`).toEqual([]);
        }
      });
    });
  }
}
