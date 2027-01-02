import { readFile } from 'node:fs/promises';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createEvent } from './event.ts';
import { findOverflow } from './overflow.ts';

// Package 2.1: the list of expected guests. Every test runs with and without JavaScript.

const LONG = 'Donaudampfschifffahrtsgesellschaft';
const hasScripts = () => test.info().project.use.javaScriptEnabled !== false;
/** Without this, a test can be faster than the scripts of a page that has some. */
const settle = async (page: Page) => {
  if (hasScripts() && /\/(household|remove)\?/.test(page.url())) {
    await expect(page.locator('#svelte-announcer')).toHaveCount(1);
  }
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
/** The households on the page, as they stand there. */
const rows = (page: Page) => page.locator('ul.households strong');

const LIST = `- Anna Müller
Tom Weber + Lea Weber + Mia (Kind)

Beat Roth`;

test.describe('a host', () => {
  test.use({ locale: 'de-CH' });

  test('pastes a list, corrects it, changes it and takes it to the next event', async ({
    page
  }) => {
    const party = await createEvent({ locale: 'en-GB' });
    await page.goto(party.hostLink);
    await link(page, 'Erwartete Gäste').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Erwartete Gäste');
    await expect(page.getByText('keine Telefonnummern')).toBeVisible();
    await expect(page.getByText('Noch ist niemand auf der Liste.')).toBeVisible();
    await link(page, 'Mehrere auf einmal eintragen').click();

    // A problem names its line, and the text stays.
    const field = page.getByLabel('Namen', { exact: true });
    await field.fill(`${LIST} +`);
    await button(page, 'Vorschau').click();
    const alert = page.getByRole('alert');
    await expect(alert).toBeFocused();
    await expect(alert).toContainText('Zeile 4 («Beat Roth +»): Hier fehlt ein Name.');
    await expect(field).toHaveValue(`${LIST} +`);
    await field.fill(LIST);
    await button(page, 'Vorschau').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Stimmt das so?');
    await expect(page.getByRole('status')).toContainText(
      'Erkannt: 3 Haushalte, 4 Erwachsene, 1 Kind.'
    );
    await expect(rows(page)).toHaveText([
      ...['Anna Müller', 'Tom Weber, Lea Weber, Mia (Kind)', 'Beat Roth']
    ]);

    // Back to the text and forward again.
    await button(page, 'Text ändern').click();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(LIST);
    await field.fill(`${LIST}\nanna müller`);
    await button(page, 'Vorschau').click();
    await expect(page.getByText('Diese Namen kommen mehrmals vor')).toContainText('Anna Müller');
    await button(page, 'Zur Liste hinzufügen').click();
    await page.waitForURL(/\/host\/expected$/);
    await expect(page.getByRole('status')).toContainText('Deine Liste ist ergänzt.');
    await expect(rows(page)).toHaveCount(4);
    await expect(page.locator('.key-figure .main strong')).toHaveText('6');
    await expect(page.locator('.key-figure').getByRole('listitem')).toHaveText(['4 Haushalte']);
    // Said once.
    await page.reload();
    await expect(page.getByRole('status')).toHaveCount(0);

    // One household more, without the preview.
    await field.fill('Zoë + Finn (Kind)');
    await button(page, 'Eintragen').click();
    await expect(rows(page).last()).toHaveText('Zoë, Finn (Kind)');

    // Another name and another age.
    await link(page, 'Bearbeiten: Zoë, Finn (Kind)').click();
    await settle(page);
    await page.getByLabel('Person 1', { exact: true }).fill('- Zoë');
    await button(page, 'Änderungen speichern').click();
    await expect(page.getByLabel('Person 1', { exact: true })).toBeFocused();
    await expect(page.getByText('darf nicht mit einem Strich')).toBeVisible();
    await settle(page);
    await page.getByLabel('Person 1', { exact: true }).fill('Zoë Keller');
    await page.getByLabel('Alter von Person 2').selectOption('Erwachsen');
    await button(page, 'Änderungen speichern').click();
    await expect(page.getByRole('status')).toContainText('Die Änderung ist gespeichert.');
    await expect(rows(page).last()).toHaveText('Zoë Keller, Finn');

    // Somebody joins, somebody leaves, and two households become one.
    await link(page, 'Bearbeiten: Beat Roth').click();
    await settle(page);
    await page.getByLabel('Name der neuen Person').fill('Nina (Kind)');
    await button(page, 'Person hinzufügen').click();
    await link(page, 'Bearbeiten: Beat Roth, Nina (Kind)').click();
    await settle(page);
    await button(page, 'Nina (Kind) herauslösen').click();
    await expect(rows(page)).toHaveText([
      ...['Anna Müller', 'Tom Weber, Lea Weber, Mia (Kind)', 'Beat Roth', 'Nina (Kind)'],
      ...['anna müller', 'Zoë Keller, Finn']
    ]);
    await link(page, 'Bearbeiten: Nina (Kind)').click();
    await settle(page);
    await page.getByLabel('Anderer Haushalt').selectOption('Tom Weber, Lea Weber, Mia (Kind)');
    await button(page, 'Zusammenlegen').click();
    await expect(rows(page).nth(1)).toHaveText('Tom Weber, Lea Weber, Mia (Kind), Nina (Kind)');

    // Removing asks first: a household, and one person of another one.
    await link(page, 'Entfernen: anna müller').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Haushalt entfernen?');
    await link(page, 'Abbrechen').click();
    await expect(rows(page)).toHaveCount(5);
    await link(page, 'Entfernen: anna müller').click();
    await settle(page);
    await button(page, 'Haushalt entfernen').click();
    await expect(page.getByRole('status')).toContainText('Der Eintrag ist entfernt.');
    await link(page, 'Entfernen: Zoë Keller, Finn').click();
    await link(page, 'Entfernen: Finn').click();
    await expect(page.getByText('Im Haushalt bleiben: Zoë Keller')).toBeVisible();
    await settle(page);
    await button(page, 'Person entfernen').click();
    const kept = [
      ...['Anna Müller', 'Tom Weber, Lea Weber, Mia (Kind), Nina (Kind)', 'Beat Roth'],
      'Zoë Keller'
    ];
    await expect(rows(page)).toHaveText(kept);

    // The file, in the language of the event, fills the list of the next one, which is a draft.
    await expect(page.getByText('löscht vite.in nicht')).toBeVisible();
    const started = page.waitForEvent('download');
    await link(page, 'Textdatei herunterladen').click();
    const file = await started;
    expect(file.suggestedFilename()).toBe('erwartete-gaeste.txt');
    const text = await readFile(await file.path(), 'utf8');
    expect(text).toBe(
      'Anna Müller\nTom Weber + Lea Weber + Mia (child) + Nina (child)\nBeat Roth\nZoë Keller\n'
    );
    const next = await createEvent({ status: 'draft' });
    await page.goto(next.hostLink);
    await link(page, 'Erwartete Gäste').click();
    await link(page, 'Mehrere auf einmal eintragen').click();
    await field.fill(text);
    await button(page, 'Vorschau').click();
    await button(page, 'Zur Liste hinzufügen').click();
    await expect(rows(page)).toHaveText(kept);
    await link(page, 'Zur Vorschau').click();
    await page.waitForURL(/\/host\/preview$/);
    await expect(page.getByText('Zoë Keller')).toHaveCount(0);

    // Guests see nothing of all this.
    for (const invitation of [party.invitation, next.invitation]) {
      await page.goto(invitation);
      await expect(page.getByText(/Zoë Keller|Beat Roth/)).toHaveCount(0);
    }
  });

  test('with two devices sees what has changed, and keeps the own input', async ({
    page,
    context
  }) => {
    const party = await createEvent();
    await page.goto(party.hostLink);
    await page.goto(`${party.invitation}/host/expected`);
    await page.getByLabel('Namen', { exact: true }).fill('Tom + Lea');
    await button(page, 'Eintragen').click();
    await link(page, 'Bearbeiten: Tom, Lea').click();
    await settle(page);
    const other = await context.newPage();
    await other.goto(page.url());
    await settle(other);
    await other.getByLabel('Person 2', { exact: true }).fill('Lena');
    await button(other, 'Änderungen speichern').click();
    await expect(rows(other)).toHaveText(['Tom, Lena']);

    await page.getByLabel('Person 1', { exact: true }).fill('Tim');
    await button(page, 'Änderungen speichern').click();
    await expect(page.getByRole('alert')).toBeFocused();
    await expect(page.getByText('Tom, Lena', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Person 1', { exact: true })).toHaveValue('Tim');
    await other.reload();
    await expect(rows(other)).toHaveText(['Tom, Lena']);
    await settle(page);
    await page.getByLabel('Person 2', { exact: true }).fill('Lena');
    await button(page, 'Änderungen speichern').click();
    await expect(rows(page)).toHaveText(['Tim, Lena']);
  });
});

test.describe('the pages', () => {
  /** Opens each page and each of its states once, with long texts. */
  async function forEachPage(page: Page, check: (name: string) => Promise<void>) {
    const party = await createEvent();
    const base = `${party.invitation}/host/expected`;
    const text = page.locator('textarea[name=list]');
    const send = (action: string) =>
      page.locator(`main form[action*="?/${action}"] button`).first();
    await page.goto(party.hostLink);
    await page.goto(base);
    await check('empty');
    await page.locator('input[name=household]').fill('(Kind)');
    await page.locator('main form button').click();
    await expect(page.locator('input[name=household]')).toBeFocused();
    await check('empty with a problem');
    await page.goto(`${base}/add`);
    await check('text');
    const lines = [
      ...[
        'Anna Müller',
        `${LONG.repeat(2)} + ${LONG} (Kind)`,
        'Tom + Lea + Mia (Kind)',
        'Anna Müller'
      ],
      ...Array.from({ length: 8 }, (_, index) => `Gast ${index} + Begleitung ${index}`)
    ];
    await text.fill([...lines, `${LONG.repeat(3)}`, 'Ben +'].join('\n'));
    await send('preview').click();
    await expect(page.getByRole('alert')).toBeFocused();
    await check('text with problems');
    await text.fill(lines.join('\n'));
    await send('preview').click();
    await expect(page.getByRole('status')).toBeFocused();
    await check('preview');
    await send('save').click();
    await page.waitForURL(/\/expected$/);
    await check('list');
    const second = page.locator('ul.households li').nth(1).getByRole('link');
    await second.first().click();
    await settle(page);
    await check('household');
    const address = page.url();
    await page.locator('input[name^=name_]').first().fill('- x');
    await send('people').click();
    await expect(page.locator('input[name^=name_]').first()).toBeFocused();
    await check('household with a problem');
    const other = await page.context().newPage();
    await other.goto(address);
    await settle(other);
    await other.locator('input[name=name_new]').fill('Zoë');
    await other.locator('main form[action*="?/add"] button').click();
    await other.waitForURL(/\/expected$/);
    await other.close();
    await settle(page);
    await page.locator('input[name^=name_]').first().fill('Somebody');
    await send('people').click();
    await expect(page.getByRole('alert')).toBeFocused();
    await check('outdated household');
    await page.goto(address.replace('household', 'remove'));
    await settle(page);
    await check('removing a household');
    await page.locator('main ul a').last().click();
    await settle(page);
    await check('removing a person');
    await page.locator('main form button').click();
    await expect(page.getByRole('status')).toBeFocused();
    await check('removed');

    // Another device removes the household, and later cancels the event.
    await page.goto(address);
    await settle(page);
    const device = await page.context().newPage();
    await device.goto(address.replace('household', 'remove'));
    await settle(device);
    await device.locator('main form button').click();
    await device.waitForURL(/\/expected$/);
    await page.locator('input[name^=name_]').first().fill(LONG.repeat(2));
    await send('people').click();
    await expect(page.getByRole('alert')).toBeFocused();
    await expect(page.locator('textarea[readonly]')).toHaveValue(new RegExp(LONG.repeat(2)));
    await check('household that is gone');
    await page.goto(`${base}/add`);
    await text.fill(lines.join('\n'));
    await device.goto(`${party.invitation}/host/cancel`);
    await device.locator('main form[action*="?/cancel"] button').click();
    await device.waitForURL(/\/host(#.*)?$/);
    await device.close();
    await send('preview').click();
    await expect(page.getByRole('status')).toBeFocused();
    await expect(page.locator('textarea[readonly]')).toHaveValue(lines.join('\n'));
    await check('text after the event was cancelled');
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
                (it) => !it.startsWith('<input type="text"')
              );
              expect(wide, `${name} at ${size}`).toEqual([]);
            }
            await page.evaluate(() => {
              document.documentElement.style.fontSize = '';
            });
            const small = await page
              .locator(
                'main :is(button, a.standalone, a.button, input:not([type=hidden]), textarea, select)'
              )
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
