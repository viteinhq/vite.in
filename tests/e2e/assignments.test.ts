import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import type { ResponseInput } from '#lib/server/db/responses.ts';
import { newToken } from '#lib/server/token.ts';
import { newResponseInput, respondTo } from '../response.ts';
import { createEvent, databaseUrl, openGuests, responses } from './event.ts';
import { findOverflow } from './overflow.ts';

// Package 2.2: to which household each response belongs. Every test runs with and without JavaScript.

const LONG = 'Donaudampfschifffahrtsgesellschaft';
const hasScripts = () => test.info().project.use.javaScriptEnabled !== false;
/** Without this, a test can be faster than the scripts of a page that has some. */
const settle = async (page: Page) => {
  if (hasScripts() && /\/guests\/new/.test(page.url())) {
    await expect(page.locator('#svelte-announcer')).toHaveCount(1);
  }
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
/** The row of a response in the list of the host. */
const row = (page: Page, name: string) =>
  responses(page).filter({ has: page.locator('strong', { hasText: new RegExp(`^${name}$`) }) });
const said = (page: Page, name: string) => row(page, name).locator('.assignment p');

/** Stores a response as from a guest. */
async function respond(invitation: string, values: Partial<ResponseInput>) {
  const pool = new Pool({ connectionString: databaseUrl() });
  try {
    const publicId = invitation.slice('/e/'.length);
    const input = newResponseInput(values);
    const stored = await respondTo(drizzle({ client: pool }), publicId, newToken(), input);
    if (typeof stored !== 'object') throw new Error(`The response was not stored: ${stored}`);
  } finally {
    await pool.end();
  }
}
/** Adds a list past the preview. */
async function expectPeople(page: Page, invitation: string, text: string) {
  await page.goto(`${invitation}/host/expected/add`);
  await page.locator('textarea[name=list]').fill(text);
  await page.locator('main form[action*="?/preview"] button').first().click();
  await page.locator('main form[action*="?/save"] button').first().click();
  await page.waitForURL(/\/host\/expected$/);
}

const LIST = `Anna Müller + Beat Müller
Tom Weber + Lea Weber + Mia (Kind)
Lea Roth
Nina Keller + Jan Keller`;

test.describe('a host', () => {
  test.use({ locale: 'de-CH' });

  test('assigns responses one by one and all certain ones at once', async ({ page }) => {
    const party = await createEvent({ maxCompanions: 3 });
    for (const values of [
      { guestName: 'anna mueller' },
      { guestName: 'Weber, Tom', companionAdults: 1, adultNames: ['Lea Weber'] },
      { guestName: 'Nina K.' },
      { guestName: 'Lea' },
      { guestName: 'Onkel Fritz' }
    ]) {
      await respond(party.invitation, values);
    }
    // Without a list, nothing is different.
    await openGuests(page, party.hostLink);
    await expect(page.locator('.assignment')).toHaveCount(0);
    await expectPeople(page, party.invitation, LIST);
    await page.goto(`${party.invitation}/host/guests`);
    await settle(page);

    await expect(said(page, 'anna mueller')).toHaveText(
      'Vorschlag: Anna Müller, Beat Müller (sicher)'
    );
    await expect(said(page, 'Nina K\\.')).toHaveText(
      'Vorschlag: Nina Keller, Jan Keller (wahrscheinlich)'
    );
    await expect(said(page, 'Lea')).toHaveText('Passt zu mehreren Haushalten auf deiner Liste.');
    await expect(said(page, 'Onkel Fritz')).toHaveText('Noch keinem Haushalt zugeordnet.');
    await expect(row(page, 'Lea').getByRole('button')).toHaveCount(0);

    // All that are certain, after a look at them.
    await link(page, '2 sichere Zuordnungen bestätigen').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Stimmen diese Zuordnungen?');
    await expect(page.locator('main li strong')).toHaveText(['anna mueller', 'Weber, Tom']);
    await button(page, 'Alle sicheren bestätigen').click();
    await expect(page.getByRole('status')).toBeFocused();
    await expect(page.getByRole('status')).toContainText('Die Zuordnung ist gespeichert.');
    await expect(said(page, 'anna mueller')).toContainText('Haushalt: Anna Müller, Beat Müller');
    await expect(said(page, 'anna mueller')).toContainText('1 von 2 Personen');
    await expect(said(page, 'Weber, Tom')).toContainText('2 von 3 Personen');
    await expect(said(page, 'Nina K\\.')).toContainText('(wahrscheinlich)');
    await expect(page.getByText(/sichere Zuordnung/)).toHaveCount(0);

    // One suggestion, from the list.
    await settle(page);
    await button(page, 'Bestätigen: Nina K. gehört zu Nina Keller, Jan Keller').click();
    await expect(said(page, 'Nina K\\.')).toContainText('Haushalt: Nina Keller, Jan Keller');

    // Several fit, and none of them is chosen beforehand.
    await link(page, 'Haushalt wählen: Lea').click();
    await expect(page.getByText('Mehrere Haushalte passen.')).toBeVisible();
    await expect(page.getByRole('combobox')).toHaveValue('');
    await expect(button(page, 'Tom Weber, Lea Weber, Mia (Kind)')).toBeVisible();
    await button(page, 'Lea Roth').click();
    await expect(said(page, 'Lea')).toHaveText('Haushalt: Lea Roth');

    // Nothing fits: any household, a mistake on the way, and then nobody at all.
    await settle(page);
    await link(page, 'Haushalt wählen: Onkel Fritz').click();
    await page.getByRole('combobox').evaluate((field) => field.removeAttribute('required'));
    await button(page, 'Zuordnen').click();
    await expect(page.getByRole('combobox')).toBeFocused();
    await expect(page.getByText('Wähl einen Haushalt aus.')).toBeVisible();
    await page.getByRole('combobox').selectOption('Anna Müller, Beat Müller (schon beantwortet)');
    await button(page, 'Zuordnen').click();
    await expect(said(page, 'Onkel Fritz')).toContainText('Haushalt: Anna Müller, Beat Müller');
    await expect(page.locator('ul.repeated li')).toHaveText(['Anna Müller, Beat Müller']);
    await settle(page);
    await link(page, 'Zuordnung ändern: Onkel Fritz').click();
    await button(page, 'Nicht auf meiner Liste').click();
    await expect(page.getByRole('status')).toContainText('gehört zu niemandem');
    await expect(said(page, 'Onkel Fritz')).toHaveText('Nicht auf deiner Liste.');
    await expect(page.locator('ul.repeated')).toHaveCount(0);
    await settle(page);
    await link(page, 'Zuordnung ändern: Onkel Fritz').click();
    await button(page, 'Zuordnung aufheben').click();
    await expect(page.getByRole('status')).toContainText('Die Zuordnung ist aufgehoben.');
    await expect(said(page, 'Onkel Fritz')).toHaveText('Noch keinem Haushalt zugeordnet.');
  });

  test('with two devices sees what has been decided, and replaces nothing', async ({
    page,
    context
  }) => {
    const party = await createEvent();
    await respond(party.invitation, { guestName: 'Lea' });
    await page.goto(party.hostLink);
    await expectPeople(page, party.invitation, LIST);
    await page.goto(`${party.invitation}/host/guests`);
    await settle(page);
    await link(page, 'Haushalt wählen: Lea').click();
    const other = await context.newPage();
    await other.goto(page.url());
    await button(other, 'Lea Roth').click();
    await expect(said(other, 'Lea')).toHaveText('Haushalt: Lea Roth');

    await button(page, 'Tom Weber, Lea Weber, Mia (Kind)').click();
    await expect(page.getByRole('alert')).toBeFocused();
    await expect(page.getByRole('alert')).toContainText('anders entschieden');
    await expect(page.locator('.now')).toContainText('Haushalt: Lea Roth');
    // From here on, the form is about what the host sees now.
    await page.getByRole('combobox').selectOption('Tom Weber, Lea Weber, Mia (Kind)');
    await button(page, 'Zuordnen').click();
    await expect(said(page, 'Lea')).toContainText('Haushalt: Tom Weber, Lea Weber, Mia (Kind)');
  });

  test('enters a household by hand with its names', async ({ page, context }) => {
    const party = await createEvent({ maxCompanions: 3 });
    await openGuests(page, party.hostLink);
    await expectPeople(page, party.invitation, LIST);
    await page.goto(`${party.invitation}/host/guests`);
    await settle(page);
    const open = async () => {
      await link(page, 'Gast eintragen').click();
      await settle(page);
      await page
        .getByLabel('Haushalt auf deiner Liste (freiwillig)')
        .selectOption('Tom Weber, Lea Weber, Mia (Kind)');
      await button(page, 'Übernehmen').click();
      await expect(page.getByText('Dieser Eintrag gehört zu: Tom Weber, Lea Weber')).toBeVisible();
      await settle(page);
      await expect(page.locator('input[name=name]')).toHaveValue('Tom Weber');
      await page.locator('.status').getByLabel('Ja', { exact: true }).check();
    };
    await open();
    // Another device is faster. What is typed stays.
    const other = await context.newPage();
    await other.goto(page.url());
    await settle(other);
    await other.locator('.status').getByLabel('Ja', { exact: true }).check();
    await button(other, 'Gast eintragen').click();
    await expect(said(other, 'Tom Weber')).toHaveText('Haushalt: Tom Weber, Lea Weber, Mia (Kind)');
    await page.locator('input[name=name]').fill('Tom W.');
    await button(page, 'Gast eintragen').click();
    await expect(page.getByRole('alert')).toBeFocused();
    await expect(page.getByRole('alert')).toContainText('hat inzwischen eine Antwort');
    await expect(page.locator('input[name=name]')).toHaveValue('Tom W.');
    await settle(page);
    await button(page, 'Gast eintragen').click();
    // The full name of a companion is enough.
    await expect(said(page, 'Tom W\\.')).toContainText('(sicher)');

    // A household with a response can no longer be chosen.
    await link(page, 'Gast eintragen').click();
    await expect(page.getByLabel('Haushalt auf deiner Liste').locator('option')).toHaveText([
      ...['', 'Anna Müller, Beat Müller', 'Lea Roth', 'Nina Keller, Jan Keller']
    ]);
  });
});

test.describe('the pages', () => {
  /** Opens each page and each of its states once, with long texts. */
  async function forEachPage(page: Page, check: (name: string) => Promise<void>) {
    const party = await createEvent({ maxCompanions: 3 });
    const wide = `${LONG.repeat(2)} Muster`;
    await page.goto(party.hostLink);
    await expectPeople(
      ...([
        page,
        party.invitation,
        [
          ...['Anna Müller + Beat Müller', 'Anna Weber', `${wide} + ${LONG} (Kind)`, 'Cem Kaya'],
          ...Array.from({ length: 14 }, (_, index) => `Rosa Gast${index} + Kim Begleitung${index}`)
        ].join('\n')
      ] as const)
    );
    for (const values of [
      { guestName: wide, companionAdults: 2 },
      { guestName: 'Anna M.' },
      ...[{ guestName: 'Anna' }, { guestName: 'Rosa' }, { guestName: 'Onkel Fritz' }],
      ...[{ guestName: 'Cem Kaya' }, { guestName: 'Kaya Cem' }]
    ]) {
      await respond(party.invitation, values);
    }
    const list = `${party.invitation}/host/guests`;
    const choose = (name: string) => row(page, name).locator('.assignment a').click();
    await page.goto(list);
    await settle(page);
    await check('suggestions');
    await choose(wide);
    await check('certain suggestion');
    await page.goto(list);
    await settle(page);
    await choose('Rosa');
    await check('many households match');
    await page.goto(list);
    await settle(page);
    await choose('Onkel Fritz');
    const select = page.locator('select[name=household]');
    await select.evaluate((field) => field.removeAttribute('required'));
    await page.locator('form[action*="?/assign"] button').last().click();
    await expect(select).toBeFocused();
    await check('nothing chosen');

    // Another device says that nobody on the list has sent it.
    const device = await page.context().newPage();
    await device.goto(page.url());
    await device.locator('form[action*="?/nobody"] button').click();
    await device.waitForURL(/\/host\/guests$/);
    await select.selectOption({ index: 3 });
    await page.locator('form[action*="?/assign"] button').last().click();
    await expect(page.getByRole('alert')).toBeFocused();
    await check('decided on another device');

    await page.goto(`${list}/certain`);
    await check('all that are certain');
    await page.locator('main form button').click();
    await expect(page.getByRole('status')).toBeFocused();
    await settle(page);
    await check('households of responses');
    await choose(wide);
    await check('assigned response');
    await page.goto(`${list}/certain`);
    await check('nothing certain');

    await page.goto(`${list}/new`);
    await settle(page);
    await check('entry');
    await page.locator('select[name=household]').selectOption({ index: 1 });
    await page.locator('form.household button').click();
    await page.waitForURL(/household=/);
    await settle(page);
    await check('entry for a household');
    const taken = page.url();
    await device.goto(taken);
    await settle(device);
    await device.locator('input[name=status][value=yes]').check();
    await device.locator('main form button').last().click();
    await device.waitForURL(/\/host\/guests$/);
    await device.close();
    await page.locator('input[name=status][value=yes]').check();
    await page.locator('main form button').last().click();
    await expect(page.getByRole('alert')).toBeFocused();
    await check('entry for a household that has a response');
    await page.goto(`${list}/new?household=${new URL(taken).searchParams.get('household')}`);
    await expect(page.locator('.notice')).toBeFocused();
    await check('entry without the household of the address');
    await page.goto(`${party.invitation}/host`);
    await expect(page.locator('main a[href$="/host/guests"]')).toHaveCount(2);
    await check('event with households that have several responses');
  }

  for (const locale of ['de-CH', 'en-GB']) {
    test.describe(locale, () => {
      test.use({ locale });

      test('have no known problem', async ({ page }) => {
        test.skip(!hasScripts(), 'axe needs JavaScript');
        test.setTimeout(120_000);
        for (const colorScheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
          await forEachPage(page, async (name) => {
            const { violations } = await new AxeBuilder({ page })
              .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
              .analyze();
            expect(
              violations.map(({ id, nodes }) => [id, nodes[0]?.html]),
              `${name} ${colorScheme}`
            ).toEqual([]);
          });
        }
      });

      for (const width of [320, 360, 1280]) {
        test(`fit at ${width} pixels, also with large text`, async ({ page }) => {
          test.setTimeout(120_000);
          await page.setViewportSize({ width, height: 740 });
          await forEachPage(page, async (name) => {
            for (const size of ['100%', '200%']) {
              // A name can be longer than its field, which scrolls. A field that is too wide itself
              // makes the page wider, and that stands on a line of its own.
              const wide = (await findOverflow(page, size)).filter(
                (it) => !/^<input (?:[^>]*)type="text"/.test(it)
              );
              expect(wide, `${name} at ${size}`).toEqual([]);
            }
            await page.evaluate(() => {
              document.documentElement.style.fontSize = '';
            });
            const small = await page
              .locator('main :is(.assignment, form) :is(button, a.standalone, a.button, select)')
              .evaluateAll((controls) =>
                controls
                  .map((control) => ({ box: control.getBoundingClientRect(), control }))
                  .filter(({ box }) => box.width > 0 && (box.width < 44 || box.height < 44))
                  .map(({ box, control }) => `${box.width} x ${box.height} ${control.outerHTML}`)
              );
            expect(small, name).toEqual([]);
          });
        });
      }
    });
  }
});
