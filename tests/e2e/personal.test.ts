import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { NewEvent } from '#lib/server/db/events.ts';
import { createEvent } from './event.ts';
import { findOverflow } from './overflow.ts';

// Package 2.4: a host invites households personally, and they respond together. Every test runs with
// and without JavaScript.

test.use({ locale: 'de-CH' });

const LONG = 'Donaudampfschifffahrtsgesellschaft';
const START = new Date('2099-06-12T16:00:00Z');
const hasScripts = () => test.info().project.use.javaScriptEnabled !== false;
/** Without this, a test can be faster than the scripts of the page. */
const settle = async (page: Page) => {
  if (hasScripts()) await expect(page.locator('#svelte-announcer')).toHaveCount(1);
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const notice = (page: Page, text: string) => page.locator('.notice', { hasText: text });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });

/** An event with these households, seen by its host. */
async function gather(page: Page, text: string, values: Partial<NewEvent> = {}) {
  const party = await createEvent({
    ...{ title: 'Sommerfest', locale: 'de-CH', startsAt: START, maxCompanions: 0, ...values }
  });
  await page.goto(party.hostLink);
  await page.goto(`${party.invitation}/host/expected/add`);
  await page.locator('textarea[name=list]').fill(text);
  await page.locator('main form[action*="?/preview"] button').first().click();
  await page.locator('main form[action*="?/save"] button').first().click();
  await page.waitForURL(/\/host\/expected$/);
  return party;
}
/** Creates a link the way a host does, from the list. */
async function createLink(page: Page, invitation: string, names: string) {
  await page.goto(`${invitation}/host/expected`);
  await page.getByRole('link', { name: `Persönlicher Link: ${names}` }).click();
  await settle(page);
  await page.getByRole('button', { name: /^(Persönlichen|Weiteren) Link erstellen$/ }).click();
  await expect(notice(page, 'Der Link ist erstellt. Er erscheint nur jetzt.')).toBeFocused();
  const address = page.locator('main a[href*="/p/"]').first();
  return (await address.getAttribute('href')) ?? '';
}
const expectAccessible = async (page: Page) => {
  // The check itself needs scripts. The page is the same without them.
  if (!hasScripts()) return;
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`)).toEqual([]);
};

test('a household responds together, and everybody of it changes the same response', async ({
  page,
  browser
}) => {
  const { invitation } = await gather(page, 'Anna Muster + Ben Muster + Mia (Kind)');
  const address = await createLink(page, invitation, 'Anna Muster, Ben Muster, Mia (Kind)');
  const text = page.getByText('Du bist eingeladen: Sommerfest');
  if (hasScripts()) await expect(page.locator('textarea')).toHaveValue(/Alle Details und eure/);
  else await expect(text).toBeVisible();
  await expectAccessible(page);

  const { javaScriptEnabled, locale, baseURL } = test.info().project.use;
  const open = async () => {
    const context = await browser.newContext({ javaScriptEnabled, locale, baseURL });
    const other = await context.newPage();
    await other.goto(new URL(address).pathname);
    await other.waitForURL(/\/personal$/);
    await settle(other);
    return other;
  };
  const anna = await open();
  await expect(anna.getByText('Hallo Anna Muster, Ben Muster und Mia')).toBeVisible();
  await expect(anna.getByText('Diese Antwort sieht auch, wer den persönlichen Link')).toBeVisible();
  await expectAccessible(anna);
  const ben = await open();
  const late = await open();
  // Nobody ticked: the form says so at the right place.
  const yes = (who: Page) => who.getByRole('radio', { name: 'Ja' });
  await yes(anna).check({ force: true });
  await button(anna, 'Antwort senden').click();
  await expect(anna.getByText('Kreuze mindestens eine Person an.')).toBeVisible();
  await expect(anna.getByRole('checkbox', { name: 'Anna Muster' })).toBeFocused();
  await anna.getByRole('checkbox', { name: 'Anna Muster' }).check();
  await anna.getByRole('checkbox', { name: 'Mia (Kind)' }).check();
  await button(anna, 'Antwort senden').click();
  await anna.waitForURL(/\/reply$/);
  await expect(anna.getByRole('heading', { name: 'Dein Antwortlink' })).toBeVisible();
  await expect(anna.getByText('Diese Antwort sieht auch')).toBeVisible();

  // The same for somebody whose form has a problem. Nothing of both gets lost.
  await yes(late).check({ force: true });
  await late.locator('textarea[name=note]').fill('Mit Brot');
  await button(late, 'Antwort senden').click();
  await expect(notice(late, 'Jemand anders mit diesem persönlichen Link hat')).toBeFocused();
  await expect(late.locator('main li').filter({ hasText: 'Anna Muster' })).toContainText('Ja');
  await expect(late.getByText('Kreuze mindestens eine Person an.')).toBeVisible();
  await expect(late.locator('textarea[name=note]')).toHaveValue('Mit Brot');
  await expectAccessible(late);

  // Somebody else has had the empty form open all the time.
  await yes(ben).check({ force: true });
  await ben.getByRole('checkbox', { name: 'Ben Muster' }).check();
  await ben.locator('textarea[name=note]').fill('Mit Salat');
  await button(ben, 'Antwort senden').click();
  await expect(notice(ben, 'Jemand anders mit diesem persönlichen Link hat')).toBeFocused();
  await settle(ben);
  // What is stored now stands above the form.
  await expect(ben.getByRole('heading', { name: 'Eure Antwort' })).toBeVisible();
  await expect(ben.locator('main li').filter({ hasText: 'Anna Muster' })).toContainText('Ja');
  await expect(ben.locator('textarea[name=note]')).toHaveValue('Mit Salat');
  await ben.getByRole('checkbox', { name: 'Anna Muster' }).check();
  await button(ben, 'Antwort ändern').click();
  await ben.waitForURL(/\/personal\/reply$/);
  await expect(ben.getByText('Er liegt bei der Person, die zuerst geantwortet hat.')).toBeVisible();
  await expect(ben.getByText('Mit Salat').first()).toBeVisible();
  await expectAccessible(ben);
  await anna.reload();
  await expect(anna.getByText('Mit Salat').first()).toBeVisible();

  // The open invitation on the same device leads to the personal one.
  await ben.goto(invitation);
  await link(ben, 'Zur persönlichen Einladung').click();
  await expect(ben.getByText('Für diese Einladung gibt es schon eine Antwort.')).toBeVisible();
  await link(ben, 'Antwort löschen').click();
  await button(ben, 'Antwort löschen').click();
  await ben.waitForURL(/\/personal\/reply\/deleted$/);
  await link(ben, 'Zur Einladung').click();
  await expect(ben.locator('input[name=person]')).toHaveCount(3);

  // The host ends it. What is sent after that is refused, with an explanation.
  await page.goto(`${invitation}/host/personal`);
  await button(page, 'Alle persönlichen Links sperren').click();
  await expect(notice(page, 'Die persönlichen Links sind gesperrt.')).toBeFocused();
  await settle(ben);
  await yes(ben).check({ force: true });
  await ben.getByRole('checkbox', { name: 'Ben Muster' }).check();
  await button(ben, 'Antwort senden').click();
  await expect(ben.getByText('Dieser persönliche Link gilt nicht mehr').first()).toBeVisible();
  await anna.context().close();
  await ben.context().close();
});

test('a file with a link for every household, and the open invitation only for viewing', async ({
  page
}) => {
  const { invitation } = await gather(page, 'Anna Muster\nBen Muster + Cem Muster');
  await page.goto(`${invitation}/host/personal`);
  await expect(page.getByText('Wer sie hat, kann für alle antworten.')).toBeVisible();
  await expectAccessible(page);
  const files = [];
  // The second time is what somebody does when the file has not arrived.
  for (let times = 0; times < 2; times++) {
    const waiting = page.waitForEvent('download');
    await button(page, 'Links erstellen und herunterladen').click();
    const file = await waiting;
    expect(file.suggestedFilename()).toBe('persoenliche-links.csv');
    const chunks: Buffer[] = [];
    for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
    files.push(Buffer.concat(chunks).toString('utf8'));
  }
  expect(files[0] === files[1]).toBe(true);
  expect(files[0]?.trim().split('\r\n')).toHaveLength(3);
  await page.goto(`${invitation}/host/expected`);
  await expect(page.getByText(/^1 persönlicher Link, erstellt am /)).toHaveCount(2);

  await page.goto(`${invitation}/host/personal`);
  await expect(page.getByText('Alle Haushalte auf deiner Liste haben einen')).toBeVisible();
  await button(page, 'Auf «nur ansehen» stellen').click();
  await expect(notice(page, 'Die offene Einladung steht jetzt auf «nur ansehen».')).toBeFocused();
  await page.goto(`${invitation}/host`);
  await expect(page.getByText('Die offene Einladung steht auf «nur ansehen».')).toBeVisible();
  await expect(page.getByText('Dort kann man nur ansehen, nicht antworten.')).toBeVisible();
  await expectAccessible(page);
  await page.goto(`${invitation}/host/print/card`);
  await expect(page.getByText('Einladung ansehen: Code scannen')).toBeVisible();
  await page.goto(invitation);
  await expect(page.getByText('Bitte antworte über deinen persönlichen Link.')).toBeVisible();
  await expect(page.locator('input[name=status]')).toHaveCount(0);
});

test('a reminder with a personal link, and somebody who leaves the household', async ({ page }) => {
  const { invitation } = await gather(page, 'Anna Muster + Ben Muster\nCem Muster');
  await page.goto(`${invitation}/host/missing`);
  await settle(page);
  await link(page, 'Mit persönlichem Link erinnern: Anna Muster, Ben Muster').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Mit persönlichem Link erinnern'
  );
  await settle(page);
  await button(page, 'Link für die Erinnerung erstellen').click();
  await expect(notice(page, 'Der Link ist erstellt.')).toBeFocused();
  const share = page.getByRole('link', { name: 'Per WhatsApp' });
  const text = new URL((await share.getAttribute('href')) ?? '').searchParams.get('text') ?? '';
  expect(text.replace(/\/p\/[\w-]{43}$/, '/p/…')).toMatch(/Erinnerung[^]*Sommerfest[^]*\/p\/…$/);

  await page.goto(`${invitation}/host/expected`);
  await page.getByRole('link', { name: 'Bearbeiten: Anna Muster, Ben Muster' }).click();
  const revoke = page.getByRole('checkbox', { name: 'Alle Links dieses Haushalts gleich sperren' });
  await expect(revoke).not.toBeChecked();
  await revoke.check();
  // Nobody leaves before the host has chosen somebody.
  await revoke.press('Enter');
  await expect(page).toHaveURL(/\/household\?id=/);
  await page.getByRole('radio', { name: 'Ben Muster' }).check({ force: true });
  await revoke.press('Enter');
  await page.waitForURL(/\/host\/expected$/);
  await expect(page.getByText('persönlicher Link, erstellt am')).toHaveCount(0);
});

test('long names stay inside of the window', async ({ page }) => {
  test.skip(!hasScripts(), 'Measuring needs scripts');
  await page.setViewportSize({ width: 320, height: 640 });
  const people = [1, 2, 3].map((n) => `${LONG} ${n}`).join(' + ');
  const { invitation } = await gather(page, people, { title: LONG });
  const names = [1, 2, 3].map((n) => `${LONG} ${n}`).join(', ');
  const address = await createLink(page, invitation, names);
  expect(await findOverflow(page)).toEqual([]);
  await page.goto(new URL(address).pathname);
  expect(await findOverflow(page)).toEqual([]);
  for (const path of ['/host/personal', '/host/expected', '/host/missing', '/personal']) {
    await page.goto(invitation + path);
    expect(await findOverflow(page)).toEqual([]);
  }
  await page.goto(`${invitation}/personal`);
  await settle(page);
  await page.getByRole('radio', { name: 'Ja' }).check({ force: true });
  await page.getByRole('checkbox').first().check();
  await button(page, 'Antwort senden').click();
  await page.waitForURL(/\/reply$/);
  for (const path of ['/personal', '/personal/reply', '/personal/reply/delete']) {
    await page.goto(invitation + path);
    expect(await findOverflow(page)).toEqual([]);
  }
});
