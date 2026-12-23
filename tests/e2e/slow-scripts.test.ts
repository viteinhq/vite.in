import { expect, test, type Page } from '@playwright/test';
import { createEvent } from './event.ts';

// The scripts arrive only when a test allows it. So it is certain what happens before and after.

test.use({ locale: 'en-US' });
test.skip(({ javaScriptEnabled }) => javaScriptEnabled === false, 'Without scripts, none is late');

/** Holds back all scripts. The result lets them through and waits until the page uses them. */
async function holdScripts(page: Page) {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/_app/**/*.js', async (route) => {
    await released;
    await route.continue();
  });
  return async () => {
    // SvelteKit adds this element once it has taken over the page.
    await expect(page.locator('#svelte-announcer')).toHaveCount(0);
    release();
    await expect(page.locator('#svelte-announcer')).toHaveCount(1);
  };
}

const open = (page: Page, address: string) => page.goto(address, { waitUntil: 'commit' });
const send = (page: Page) => page.getByRole('button', { name: /(Send|Change) response/ }).click();
const fill = async (page: Page, name: string, status: string, note: string) => {
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel(status, { exact: true }).check();
  await page.getByLabel('Note').fill(note);
};
const shows = async (page: Page, name: string, status: string, note: string) => {
  await expect(page.getByLabel('Your name')).toHaveValue(name);
  await expect(page.getByLabel(status, { exact: true })).toBeChecked();
  await expect(page.getByLabel('Note')).toHaveValue(note);
};
const stored = async (page: Page, name: string, status: string, note: string) => {
  await expect(page.getByRole('listitem')).toHaveText(`${name} ${note} ${status}`);
};

test('an invitation keeps what the guest enters before the scripts arrive', async ({ page }) => {
  const { invitation } = await createEvent();
  const letScriptsIn = await holdScripts(page);
  await open(page, invitation);
  await fill(page, 'Ada', 'No', 'Next time');
  await letScriptsIn();
  await shows(page, 'Ada', 'No', 'Next time');
  await send(page);
  await stored(page, 'Ada', 'No', 'Next time');
});

test('a response keeps what the guest changes before the scripts arrive', async ({
  page,
  context
}) => {
  const { invitation, hostLink } = await createEvent();
  await page.goto(invitation);
  await fill(page, 'Ada', 'Yes', 'I bring cake');
  await send(page);
  await stored(page, 'Ada', 'Yes', 'I bring cake');

  const late = await context.newPage();
  const letScriptsIn = await holdScripts(late);
  await open(late, `${invitation}/reply`);
  await shows(late, 'Ada', 'Yes', 'I bring cake');
  await fill(late, 'Ada L.', 'No', 'I am ill');
  await letScriptsIn();
  await shows(late, 'Ada L.', 'No', 'I am ill');
  await send(late);
  await stored(late, 'Ada L.', 'No', 'I am ill');
  await late.goto(hostLink);
  await stored(late, 'Ada L.', 'No', 'I am ill');
});

test('a response keeps the caret and the selection when the scripts arrive', async ({
  page,
  context
}) => {
  const { invitation } = await createEvent();
  await page.goto(invitation);
  await fill(page, 'Ada', 'Yes', 'I bring cake');
  await send(page);
  await stored(page, 'Ada', 'Yes', 'I bring cake');

  for (const [label, start, end, expected] of [
    ['Your name', 0, 3, 'Bob'],
    ['Your name', 1, 1, 'ABobda'],
    ['Note', 0, 12, 'Bob'],
    ['Note', 2, 7, 'I Bob cake']
  ] as const) {
    const late = await context.newPage();
    const letScriptsIn = await holdScripts(late);
    await open(late, `${invitation}/reply`);
    const field = late.getByLabel(label);
    await field.focus();
    await field.evaluate(
      (input: HTMLInputElement | HTMLTextAreaElement, [from, to]) =>
        input.setSelectionRange(from, to),
      [start, end] as const
    );
    await letScriptsIn();
    await late.keyboard.type('Bob');
    await expect(field).toHaveValue(expected);
    await late.close();
  }
});

test('a rejected form keeps values and problems, and then the corrections', async ({ page }) => {
  const { invitation } = await createEvent();
  await page.goto(invitation);
  for (const address of [invitation, `${invitation}/reply`]) {
    await fill(page, ' ', 'Maybe', 'I bring cake');
    const letScriptsIn = await holdScripts(page);
    await send(page);
    const name = page.getByLabel('Your name');
    await expect(name).toHaveAccessibleDescription(/Enter your name/);
    await shows(page, '', 'Maybe', 'I bring cake');
    await page.getByLabel('Note').fill('I bring two cakes');
    await letScriptsIn();
    await expect(name).toHaveAccessibleDescription(/Enter your name/);
    await shows(page, '', 'Maybe', 'I bring two cakes');
    await expect(page).toHaveURL(address);

    await fill(page, 'Ada', 'No', 'I bring two cakes');
    await send(page);
    await stored(page, 'Ada', 'No', 'I bring two cakes');
  }
});

test('after going back, the form keeps what it shows', async ({ page }) => {
  const { invitation } = await createEvent();
  await page.goto(invitation);
  await fill(page, 'Ada', 'Yes', 'I bring cake');
  await send(page);
  await stored(page, 'Ada', 'Yes', 'I bring cake');
  for (const [address, name] of [
    [`${invitation}/reply`, 'Bob'],
    [invitation, 'Cleo']
  ] as const) {
    await page.goto(address);
    await fill(page, name, 'No', 'Changed');
    await page.goto('/');
    const letScriptsIn = await holdScripts(page);
    await page.goBack({ waitUntil: 'commit' });
    const fields = () =>
      page
        .getByLabel('Your name')
        .evaluate((input: HTMLInputElement) => [
          ...new FormData(input.form ?? undefined).entries()
        ]);
    // The browser decides whether it restores the fields. What it shows must not change any more.
    await expect(page.getByRole('contentinfo')).toBeVisible();
    const before = (await fields()).filter(([field]) => field !== 'token');
    await letScriptsIn();
    expect((await fields()).filter(([field]) => field !== 'token')).toEqual(before);

    await fill(page, name, 'Maybe', 'After going back');
    await send(page);
    await stored(page, name, 'Maybe', 'After going back');
  }
});
