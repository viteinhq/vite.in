import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import DE from '../../messages/de-CH.json' with { type: 'json' };
import EN from '../../messages/en-GB.json' with { type: 'json' };
import { createEvent, reveal, start } from './event.ts';

// Package 1.8: where guests find the file for their calendar, with and without scripts. The tests
// of 1.7 check the same pages in all designs for size and accessibility.

test.describe.configure({ mode: 'parallel' });
test.use({ locale: 'de-CH', viewport: { width: 360, height: 740 } });

const hasScripts = () => test.info().project.use.javaScriptEnabled !== false;
const settle = async (page: Page) => {
  if (hasScripts()) await expect(page.locator('#svelte-announcer')).toHaveCount(1);
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
/** Every link to the file, whatever it is called. */
const files = (page: Page) => page.locator('a[href$="/calendar.ics"]');

/** Next year, because the form takes no date that is far away. */
const YEAR = new Date().getFullYear() + 1;
const createParty = (values: Parameters<typeof createEvent>[0] = {}) =>
  createEvent({
    ...{ title: 'Sommerfest', theme: 'plakat', locale: 'de-CH', maxCompanions: 3 },
    ...{ startsAt: new Date(`${YEAR}-06-05T16:00:00Z`), locationName: 'Scheune', ...values }
  });
const respond = async (page: Page, invitation: string, status = 'Ja') => {
  await page.goto(invitation);
  await settle(page);
  await page.locator('.status').getByLabel(status, { exact: true }).check();
  await page.getByLabel('Dein Name').fill('Mia');
  await button(page, 'Antwort senden').click();
  await expect(page).toHaveURL(/\/reply$/);
};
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
const cancel = async (page: Page, invitation: string) => {
  await page.goto(`${invitation}/host/cancel`);
  await settle(page);
  await button(page, DE.cancel_button).click();
  await expect(page).toHaveURL(/\/host$/);
};
const takeBack = async (page: Page, invitation: string) => {
  await page.goto(`${invitation}/host/cancel`);
  await button(page, DE.reinstate_button).click();
  await expect(page).toHaveURL(/\/host$/);
};
const MOVE = { start_date: `${YEAR}-06-12` };
/** Clicks, and reads what the browser stores. The page stays where it is. */
const load = async (page: Page, name: string) => {
  const address = page.url();
  const [download] = await Promise.all([page.waitForEvent('download'), link(page, name).click()]);
  expect(download.suggestedFilename()).toBe('invitation.ics');
  expect(page.url()).toBe(address);
  return readFile(await download.path(), 'utf8');
};

test('one tap on the invitation loads the event, without a response', async ({ page }) => {
  const { invitation } = await createParty();
  await page.goto(invitation);
  await expect(files(page)).toHaveCount(1);
  const file = await load(page, DE.calendar_add);
  expect(file).toContain(`DTSTART:${YEAR}0605T160000Z\r\n`);
  expect(file).toContain('SUMMARY:Sommerfest\r\n');
});

test('it is offered after "Ja" and "Vielleicht", and not after "Nein"', async ({ page }) => {
  const { invitation } = await createParty();
  await respond(page, invitation);
  await expect(files(page)).toHaveCount(1);
  expect(await load(page, DE.calendar_add)).toContain('SEQUENCE:0');
  await page.context().clearCookies();
  await respond(page, invitation, 'Vielleicht');
  await expect(files(page)).toHaveCount(1);
  await page.context().clearCookies();
  await respond(page, invitation, 'Nein');
  await expect(files(page)).toHaveCount(0);
});

test('a new date makes an earlier entry outdated, until the guest confirms', async ({ page }) => {
  const { invitation, hostLink } = await createParty();
  await page.goto(hostLink);
  await respond(page, invitation);
  await expect(page.getByText(DE.calendar_outdated)).toHaveCount(0);
  await edit(page, invitation, MOVE);
  const box = page.locator('section').filter({ hasText: DE.confirm_moved });
  for (const path of ['', '/reply', '/reply/confirm']) {
    await page.goto(invitation + path);
    await expect(box).toContainText(DE.calendar_outdated);
    await expect(link(page, DE.calendar_add_new)).toHaveCount(1);
    // The invitation also offers it next to the date.
    await expect(files(page)).toHaveCount(path === '' ? 2 : 1);
  }
  expect(await load(page, DE.calendar_add_new)).toMatch(/SEQUENCE:1\r\n[^]*DTSTART:\d{4}0612T/);
  await button(page, '«Ja» bestätigen').click();
  await expect(page.getByText(DE.confirm_done)).toBeVisible();
  await expect(page.getByText(DE.calendar_outdated)).toHaveCount(0);
  // Right below the message, so that nobody has to look for it.
  const [message, next] = [
    await page.getByText(DE.confirm_done).boundingBox(),
    await link(page, DE.calendar_add).boundingBox()
  ];
  const distance = (next?.y ?? 0) - (message?.y ?? 0) - (message?.height ?? 0);
  expect(distance).toBeGreaterThanOrEqual(0);
  expect(distance).toBeLessThan(60);
});

test('a form for the date before says once that an earlier entry is outdated', async ({
  page,
  browser
}) => {
  const { invitation, hostLink } = await createParty();
  const other = await browser.newContext({
    locale: 'de-CH',
    javaScriptEnabled: hasScripts()
  });
  try {
    const host = await other.newPage();
    await host.goto(hostLink);
    await respond(page, invitation);
    await settle(page);
    // The page of the response is open while the start moves.
    await edit(host, invitation, MOVE);
    await button(page, DE.response_change).click();
    await expect(page.getByRole('alert')).toBeFocused();
    await expect(page.getByText(DE.calendar_outdated)).toHaveCount(1);
    await expect(link(page, DE.calendar_add_new)).toHaveCount(1);
    await expect(files(page)).toHaveCount(1);
    expect(await load(page, DE.calendar_add_new)).toContain(`DTSTART:${YEAR}0612T`);
    // With it, the guest agrees to the new date.
    await button(page, DE.response_change).click();
    await expect(page).toHaveURL(/\/reply$/);
    await expect(page.getByText(DE.calendar_outdated)).toHaveCount(0);
    await expect(link(page, DE.calendar_add)).toHaveCount(1);

    // The same with the form of the invitation, for somebody else on the same device.
    await page.goto(invitation);
    await settle(page);
    await edit(host, invitation, { start_date: `${YEAR}-06-19` });
    await page.locator('.status').getByLabel('Ja', { exact: true }).check();
    await page.getByLabel('Dein Name').fill('Noah');
    await button(page, 'Antwort senden').click();
    await expect(page.getByRole('alert')).toBeFocused();
    await expect(page.getByText(DE.calendar_outdated)).toHaveCount(1);
    await expect(link(page, DE.calendar_add_new)).toHaveCount(1);
  } finally {
    await other.close();
  }
});

test('an event that takes place after all keeps its entry, unless it has moved', async ({
  page
}) => {
  const { invitation, hostLink } = await createParty();
  await page.goto(hostLink);
  await respond(page, invitation);
  await cancel(page, invitation);
  await takeBack(page, invitation);
  await page.goto(`${invitation}/reply`);
  await expect(page.getByText(DE.confirm_reinstated)).toBeVisible();
  await expect(page.getByText(DE.calendar_outdated)).toHaveCount(0);
  await expect(link(page, DE.calendar_add)).toHaveCount(1);
  // Moved, cancelled and taken back: the last question is another one, but the date is new.
  await edit(page, invitation, MOVE);
  await cancel(page, invitation);
  await takeBack(page, invitation);
  await page.goto(`${invitation}/reply`);
  await expect(page.getByText(DE.confirm_reinstated)).toBeVisible();
  await expect(page.getByText(DE.calendar_outdated)).toBeVisible();
  await expect(files(page)).toHaveCount(1);
});

test('a cancelled event offers its cancellation, and one that has begun nothing', async ({
  page
}) => {
  const { invitation, hostLink } = await createParty();
  await page.goto(hostLink);
  await respond(page, invitation);
  await cancel(page, invitation);
  for (const path of ['', '/reply']) {
    await page.goto(invitation + path);
    await expect(files(page)).toHaveCount(1);
    const file = await load(page, DE.calendar_add_cancelled);
    expect(file).toContain('STATUS:CANCELLED');
    expect(file).toContain('SUMMARY:Abgesagt: Sommerfest');
  }
  await takeBack(page, invitation);
  await start(invitation);
  for (const path of ['', '/reply']) {
    await page.goto(invitation + path);
    await expect(files(page)).toHaveCount(0);
  }
  // Whoever has the address can still load it.
  expect((await page.request.get(`${invitation}/calendar.ics`)).status()).toBe(200);
});

test('previews show the entry, but nobody can use it, because a draft has no file', async ({
  page
}) => {
  const { invitation, hostLink } = await createParty({ status: 'draft' });
  await page.goto(hostLink);
  await expect(page).toHaveURL(/\/host\/preview$/);
  const check = async () => {
    const entry = page.locator('article').getByText(DE.calendar_add, { exact: true });
    await expect(entry).toBeVisible();
    await expect(entry).toHaveRole('link');
    await expect(entry).toBeDisabled();
    await expect(entry).not.toHaveAttribute('href');
    const takesFocus = await entry.evaluate((element) => {
      (element as HTMLElement).focus();
      return document.activeElement === element;
    });
    expect(takesFocus).toBe(false);
    // It looks like a link, as on the page of the guests.
    await expect(entry).toHaveCSS('text-decoration-line', 'underline');
    await expect(files(page)).toHaveCount(0);
  };
  await check();
  if (!hasScripts()) return;
  await page.goto(`${invitation}/host/edit`);
  await settle(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await check();
});

test('an English invitation offers it in English', async ({ page }) => {
  const { invitation } = await createParty({ locale: 'en-GB' });
  await page.goto(invitation);
  await expect(link(page, EN.calendar_add)).toBeVisible();
});
