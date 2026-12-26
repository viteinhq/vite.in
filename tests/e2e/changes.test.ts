import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { THEMES } from '../../src/lib/ui/themes.ts';
import DE from '../../messages/de-CH.json' with { type: 'json' };
import { formatEventDate } from '#lib/event-time.ts';
import { createEvent, openGuests, responses, reveal, start } from './event.ts';
import { findOverflow } from './overflow.ts';

// Package 1.7: a new date, a cancellation, and two devices, with and without scripts.

test.describe.configure({ mode: 'parallel' });
test.use({ locale: 'de-CH', viewport: { width: 360, height: 740 } });

const hasScripts = () => test.info().project.use.javaScriptEnabled !== false;
const settle = async (page: Page) => {
  if (hasScripts()) await expect(page.locator('#svelte-announcer')).toHaveCount(1);
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });

/** Next year, because the form takes no date that is far away. */
const YEAR = new Date().getFullYear() + 1;
const START = new Date(`${YEAR}-06-05T16:00:00Z`);
const NEXT = new Date(`${YEAR}-06-12T16:00:00Z`);
const dayOf = (date: Date, locale = 'de-CH') => formatEventDate(date, 'Europe/Zurich', locale);

const createParty = (values: Parameters<typeof createEvent>[0] = {}) =>
  createEvent({
    ...{ title: 'Sommerfest', theme: 'plakat', locale: 'de-CH', maxCompanions: 3 },
    ...{ startsAt: START, locationName: 'Scheune', ...values }
  });
const respond = async (page: Page, invitation: string, name = 'Mia') => {
  await page.goto(invitation);
  await settle(page);
  await page.locator('.status').getByLabel('Ja', { exact: true }).check();
  await page.getByLabel('Dein Name').fill(name);
  await button(page, 'Antwort senden').click();
  await expect(page).toHaveURL(/\/reply$/);
};
/** Changes the event with its form. */
const edit = async (page: Page, invitation: string, fields: Record<string, string>) => {
  await page.goto(`${invitation}/host/edit`);
  await settle(page);
  for (const [name, value] of Object.entries(fields)) {
    await reveal(page, name);
    await page.locator(`[name=${name}]`).fill(value);
  }
  await button(page, DE.edit_save).click();
  await expect(page).toHaveURL(/\/host$/);
};
const cancel = async (page: Page, invitation: string, message = '') => {
  await page.goto(`${invitation}/host`);
  await link(page, DE.cancel_button).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(DE.cancel_title);
  await settle(page);
  await page.getByLabel(DE.cancel_message).fill(message);
  await button(page, DE.cancel_button).click();
  await expect(page).toHaveURL(/\/host$/);
};
const MOVE = { start_date: `${YEAR}-06-12` };

test('a guest sees what has changed, and confirms with one tap', async ({ page }) => {
  const { invitation, hostLink } = await createParty();
  await page.goto(hostLink);
  await expect(page.getByText(DE.tell_title)).toHaveCount(0);
  await respond(page, invitation);
  await edit(page, invitation, { ...MOVE, location: 'Garten' });
  await expect(page.locator('.key-figure')).toContainText('davon nicht bestätigt: 1');

  await page.goto(invitation);
  const news = page.locator('.news');
  await expect(news).toContainText(/^Geändert am /);
  await expect(news.locator('dt')).toHaveText(['Termin', 'Ort']);
  await expect(news).toContainText(dayOf(START));
  await expect(news).toContainText(dayOf(NEXT));
  await expect(news).toContainText('Scheune');
  await expect(page.getByRole('heading', { name: DE.confirm_moved })).toBeVisible();
  await button(page, '«Ja» bestätigen').click();
  await expect(page).toHaveURL(/\/reply$/);
  await expect(page.getByText(DE.confirm_done)).toBeVisible();
  await expect(page.getByText(DE.confirm_moved)).toHaveCount(0);
  await page.goto(invitation);
  await expect(news).toBeVisible();
  await expect(page.getByText(DE.confirm_moved)).toHaveCount(0);
  await page.goto(`${invitation}/host`);
  await expect(page.locator('.key-figure')).not.toContainText('nicht bestätigt');
});

test('the host enters what a guest has said', async ({ page }) => {
  const { invitation, hostLink } = await createParty();
  await page.goto(hostLink);
  await respond(page, invitation);
  await edit(page, invitation, MOVE);
  await openGuests(page, hostLink);
  const row = responses(page).first();
  await expect(row.locator('.status')).toHaveText('Ja (nicht bestätigt)');
  await link(page, 'Bestätigung eintragen: Mia').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(DE.guest_confirm_title);
  await button(page, DE.guest_confirm_short).click();
  await expect(page.getByRole('status')).toContainText(DE.guests_confirmed);
  await expect(row.locator('.status')).toHaveText('Ja');
  await expect(link(page, 'Bestätigung eintragen: Mia')).toHaveCount(0);
});

test('an event is cancelled with a message, and takes place after all', async ({ page }) => {
  const { invitation, hostLink } = await createParty();
  await page.goto(hostLink);
  await respond(page, invitation);
  await cancel(page, invitation, 'Wir sind krank.\nEs tut uns leid!');
  await expect(page.getByText(DE.host_cancelled)).toBeVisible();
  await expect(page.getByText('Wir sind krank.')).toBeVisible();
  for (const name of [DE.edit_title, DE.questions_title])
    await expect(link(page, name)).toHaveCount(0);

  await page.goto(invitation);
  await expect(page.locator('.news')).toContainText('Abgesagt');
  await expect(page.locator('.news')).toContainText('Es tut uns leid!');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sommerfest');
  await expect(page.locator('.facts')).toContainText('5');
  await expect(button(page, 'Antwort senden')).toHaveCount(0);
  await expect(page.getByText(DE.response_cancelled)).toBeVisible();
  // The guest can still delete the response.
  await page.goto(`${invitation}/reply`);
  await expect(link(page, DE.response_delete)).toBeVisible();

  await page.goto(`${invitation}/host`);
  await link(page, DE.reinstate_button).click();
  await button(page, DE.reinstate_button).click();
  await expect(page).toHaveURL(/\/host$/);
  await expect(page.getByText(DE.host_cancelled)).toHaveCount(0);
  await page.goto(invitation);
  await expect(page.locator('.news')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: DE.confirm_reinstated })).toBeVisible();
  await button(page, '«Ja» bestätigen').click();
  await expect(page.getByText(DE.confirm_done)).toBeVisible();
});

test('a form from before the change keeps what the guest has entered', async ({
  page,
  context
}) => {
  const { invitation, hostLink } = await createParty();
  const host = await context.newPage();
  await host.goto(hostLink);
  await page.goto(invitation);
  await settle(page);
  await page.locator('.status').getByLabel('Vielleicht', { exact: true }).check();
  await page.getByLabel('Dein Name').fill('Noah');
  await page.getByLabel('Notiz').fill('Ich bringe Salat');
  await edit(host, invitation, MOVE);

  await button(page, 'Antwort senden').click();
  const alert = page.getByRole('alert');
  await expect(alert).toBeFocused();
  await expect(alert).toContainText(dayOf(NEXT));
  await expect(page.getByLabel('Dein Name')).toHaveValue('Noah');
  await expect(page.getByLabel('Notiz')).toHaveValue('Ich bringe Salat');
  await expect(page.locator('.status').getByLabel('Vielleicht', { exact: true })).toBeChecked();
  await button(page, 'Antwort senden').click();
  await expect(page).toHaveURL(/\/reply$/);
  await expect(responses(page)).toContainText('Noah');
  await openGuests(host, hostLink);
  await expect(responses(host).locator('.status')).toHaveText('Vielleicht');
});

test('a form from before the cancellation is explained', async ({ page, context }) => {
  const { invitation, hostLink } = await createParty();
  const host = await context.newPage();
  await host.goto(hostLink);
  await page.goto(invitation);
  await settle(page);
  await page.locator('.status').getByLabel('Ja', { exact: true }).check();
  await page.getByLabel('Dein Name').fill('Noah');
  await cancel(host, invitation);
  await button(page, 'Antwort senden').click();
  await expect(page.getByRole('status').filter({ hasText: DE.response_cancelled })).toBeFocused();
  await openGuests(host, hostLink);
  await expect(responses(host)).toHaveCount(0);
});

test('two devices that change the event never overwrite each other unnoticed', async ({
  page,
  context
}) => {
  const { invitation, hostLink } = await createParty({ description: 'Bringt Kuchen mit.' });
  await page.goto(hostLink);
  await page.goto(`${invitation}/host/edit`);
  await settle(page);
  await page.locator('[name=title]').fill('Grillfest');
  await reveal(page, 'description');
  await page.locator('[name=description]').fill('Bringt Salat mit.\nUnd Getränke.');
  const other = await context.newPage();
  await edit(other, invitation, { title: 'Gartenfest', location: 'Garten' });

  await button(page, DE.edit_save).click();
  const alert = page.getByRole('alert');
  await expect(alert).toBeFocused();
  await expect(alert).toContainText(DE.edit_outdated);
  await expect(page.locator('.row dt')).toHaveText([
    DE.new_event_title,
    DE.new_location,
    DE.new_description
  ]);
  await expect(page.locator('.row').first()).toContainText('Gartenfest');
  await expect(page.locator('.row').first()).toContainText('Grillfest');
  // Everything that was typed is still in the form.
  await expect(page.locator('[name=title]')).toHaveValue('Grillfest');
  await expect(page.locator('[name=description]')).toHaveValue('Bringt Salat mit.\nUnd Getränke.');
  await other.goto(invitation);
  await expect(other.getByRole('heading', { level: 1 })).toHaveText('Gartenfest');

  // The host keeps the place of the other device, and the own title.
  await settle(page);
  await reveal(page, 'location');
  await page.locator('[name=location]').fill('Garten');
  await button(page, DE.edit_save).click();
  await expect(page).toHaveURL(/\/host$/);
  await other.goto(invitation);
  await expect(other.getByRole('heading', { level: 1 })).toHaveText('Grillfest');
  await expect(other.locator('.facts')).toContainText('Garten');
});

test('the host finds a text to send, and reads that nobody else sends it', async ({
  page,
  context
}) => {
  const { invitation, hostLink } = await createParty({ locale: 'en-GB', title: 'Garden party' });
  if (hasScripts()) await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(hostLink);
  await edit(page, invitation, MOVE);
  await settle(page);
  const section = page.locator('section').filter({ hasText: DE.tell_title });
  await expect(section.getByText(DE.tell_nobody)).toBeVisible();
  const address = new URL(page.url()).origin + invitation;
  const expected = `New date: Garden party\n${dayOf(NEXT, 'en-GB')}, 18:00\nLocal time Europe/Zurich\nDoes it still suit you? Confirm your response:\n${address}`;
  const href = await section.getByRole('link', { name: DE.share_whatsapp }).getAttribute('href');
  expect(new URL(href ?? '').searchParams.get('text')).toBe(expected);
  await expect(section.getByRole('button', { name: DE.tell_copy })).toHaveCount(
    hasScripts() ? 1 : 0
  );
  if (hasScripts()) {
    await section.getByRole('button', { name: DE.tell_copy }).click();
    await expect(section.getByRole('status')).toHaveText(DE.tell_copied);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(expected);
  } else {
    await expect(section.getByText('New date: Garden party')).toContainText(address);
  }
  await cancel(page, invitation, 'We are ill.');
  await expect(section.getByRole('link', { name: DE.share_whatsapp })).toHaveAttribute(
    'href',
    /Cancelled%3A%20Garden%20party/
  );
  // The invitation is not shared as if nothing had happened.
  await expect(page.getByRole('heading', { name: DE.share_title })).toHaveCount(0);
});

test('the text still asks for a confirmation after another change, and is fully visible', async ({
  page
}) => {
  const { invitation, hostLink } = await createParty({ title: 'Sommerfest bei Lena' });
  await page.goto(hostLink);
  await respond(page, invitation);
  await edit(page, invitation, MOVE);
  await edit(page, invitation, { location: 'Garten' });
  await settle(page);
  const section = page.locator('section').filter({ hasText: DE.tell_title });
  const href = await section.getByRole('link', { name: DE.share_whatsapp }).getAttribute('href');
  const lines = (new URL(href ?? '').searchParams.get('text') ?? '').split('\n');
  expect(lines.slice(0, 4)).toEqual([
    ...['Geändert: Sommerfest bei Lena', `Neuer Termin: ${dayOf(NEXT)}, 18:00 Uhr`],
    ...['Ortszeit Europe/Zurich', DE.tell_moved_link]
  ]);
  if (!hasScripts()) return;
  const hidden = await section
    .getByLabel(DE.tell_message)
    .evaluate((field) => field.scrollHeight - field.clientHeight);
  expect(hidden).toBeLessThanOrEqual(0);
});

test('after the start, the invitation stays readable and the host has the list', async ({
  page
}) => {
  const { invitation, hostLink } = await createParty();
  await page.goto(hostLink);
  await respond(page, invitation);
  await edit(page, invitation, MOVE);
  await start(invitation);
  await page.goto(invitation);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sommerfest');
  await expect(page.getByText(DE.response_closed)).toBeVisible();
  await expect(page.getByText(DE.confirm_moved)).toHaveCount(0);
  await expect(button(page, 'Antwort senden')).toHaveCount(0);
  await openGuests(page, hostLink);
  await expect(responses(page)).toContainText('Mia');
  await page.goto(`${invitation}/host`);
  await expect(link(page, DE.cancel_button)).toHaveCount(0);
  await expect(page.getByText(DE.tell_title)).toHaveCount(0);
});

const LONG = 'Donaudampfschifffahrtsgesellschaft';
/**
 * Opens everything that this package has added, with short and with long texts. The pages without the
 * template of the event look the same for each of them, so they are opened for the first one only.
 */
async function forEachPage(
  page: Page,
  values: Parameters<typeof createEvent>[0],
  all: boolean,
  check: (name: string) => Promise<void>
) {
  const plain = all && values?.theme === THEMES[0];
  const { invitation, hostLink } = await createParty({
    ...{ locationName: LONG.repeat(2), address: `${LONG.repeat(3)}\n8000 Zürich`, ...values }
  });
  await page.goto(hostLink);
  await respond(page, invitation, LONG.repeat(2));
  await edit(page, invitation, { ...MOVE, location: 'Garten', address: LONG.repeat(4) });
  await page.goto(invitation);
  await settle(page);
  await expect(page.locator('.news')).toContainText('Geändert am');
  await check('changed');
  if (plain) {
    await page.goto(`${invitation}/reply`);
    await check('reply that needs a confirmation');
    await page.goto(`${invitation}/reply/confirm`);
    await check('confirm');
    await page.goto(`${invitation}/host`);
    await settle(page);
    await check('host after a change');
    await openGuests(page, hostLink);
    await check('list');
    await link(page, `Bestätigung eintragen: ${LONG.repeat(2)}`).click();
    await check('enter a confirmation');
  }
  if (all) {
    await page.goto(`${invitation}/host/edit`);
    await settle(page);
    await page.locator('input[name=event_state]').evaluate((field) => {
      (field as HTMLInputElement).value = 'x'.repeat(22);
    });
    await page.locator('[name=title]').fill(LONG.repeat(3));
    await button(page, DE.edit_save).click();
    await expect(page.getByRole('alert')).toBeFocused();
    await check('conflict');
    await page.goto(invitation);
    await settle(page);
    await page
      .locator('input[name=date_state]')
      .last()
      .evaluate((field) => {
        (field as HTMLInputElement).value = '';
      });
    await page.locator('.status').getByLabel('Ja', { exact: true }).check();
    await page.getByLabel('Dein Name').fill('Noah');
    await button(page, 'Antwort senden').click();
    await expect(page.getByRole('alert')).toBeFocused();
    await check('outdated form');
  }
  if (plain) {
    await page.goto(`${invitation}/host/cancel`);
    await settle(page);
    await page.getByLabel(DE.cancel_message).fill('x'.repeat(501));
    await button(page, DE.cancel_button).click();
    await expect(page.getByLabel(DE.cancel_message)).toBeFocused();
    await check('cancel with a problem');
  }
  await cancel(page, invitation, `${LONG.repeat(3)}\n${'Es tut uns leid. '.repeat(15)}`);
  if (plain) {
    await settle(page);
    await check('host after cancelling');
    await page.goto(`${invitation}/host/cancel`);
    await check('take back');
    await page.goto(`${invitation}/reply`);
    await check('reply to a cancelled event');
  }
  await page.goto(invitation);
  await settle(page);
  await expect(page.locator('.news')).toContainText('Abgesagt');
  await check('cancelled');
}

test.describe('every new page', () => {
  const DESIGNS = THEMES.flatMap((theme) => [1, 2, 3].map((variant) => [theme, variant] as const));
  for (const [theme, themeVariant] of DESIGNS) {
    test(`has no known problem in ${theme} ${themeVariant}`, async ({ page }) => {
      test.skip(!hasScripts(), 'axe needs JavaScript');
      test.setTimeout(120_000);
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await forEachPage(page, { theme, themeVariant }, themeVariant === 1, async (name) => {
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
  }

  for (const theme of THEMES) {
    for (const width of [320, 360, 1280]) {
      test(`fits in ${theme} at ${width} pixels, also with large text`, async ({ page }) => {
        test.setTimeout(120_000);
        await page.setViewportSize({ width, height: 740 });
        await forEachPage(page, { theme }, true, async (name) => {
          for (const size of ['100%', '200%']) {
            // A long text in a field of one line can be scrolled there.
            const wide = (await findOverflow(page, size)).filter(
              (html) => !html.startsWith('<input type="text"')
            );
            expect(wide, `${name} at ${size}`).toEqual([]);
          }
          await page.evaluate(() => {
            document.documentElement.style.fontSize = '';
          });
          const small = await page
            .locator(
              'main :is(button, a.standalone, input:not([type=hidden]), textarea, select, summary)'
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
  }
});
