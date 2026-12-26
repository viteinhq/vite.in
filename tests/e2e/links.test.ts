import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:https';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test as base, type BrowserContext, type Page } from '@playwright/test';
import { freePort, startApp } from '../app.ts';
import { createEvent, databaseUrl, expectRow, openGuests, responses } from './event.ts';

// An assertion that fails prints its values. So none of them contains a token.

interface Origins {
  /** The app at an address of the home network, which browsers do not trust like `localhost`. */
  http: string;
  /** The app behind a proxy that adds HTTPS. */
  https: string;
}

/** Forwards every request to the app, as a proxy in front of it does. */
async function startTlsProxy(appPort: number): Promise<Server> {
  const folder = mkdtempSync(path.join(tmpdir(), 'vitein-tls-'));
  try {
    const [key, cert] = [path.join(folder, 'key.pem'), path.join(folder, 'cert.pem')];
    const { status } = spawnSync('openssl', [
      ...['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=party.test'],
      ...['-keyout', key, '-out', cert]
    ]);
    if (status !== 0) throw new Error('openssl could not create a certificate');
    const proxy = createServer(
      { key: readFileSync(key), cert: readFileSync(cert) },
      (incoming, outgoing) => {
        const { method, url, headers } = incoming;
        const forwarded = http.request(
          { host: '127.0.0.1', port: appPort, method, path: url, headers },
          (answer) => {
            outgoing.writeHead(answer.statusCode ?? 502, answer.headers);
            answer.pipe(outgoing);
          }
        );
        incoming.pipe(forwarded);
      }
    );
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
    return proxy;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const test = base.extend<object, { origins: Origins }>({
  origins: [
    // Playwright requires this pattern.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const [httpPort, httpsAppPort] = [await freePort(), await freePort()];
      const proxy = await startTlsProxy(httpsAppPort);
      const origins = {
        http: `http://party.test:${httpPort}`,
        https: `https://party.test:${(proxy.address() as AddressInfo).port}`
      };
      const start = (ORIGIN: string, port: number) =>
        startApp({ ORIGIN, PORT: String(port), DATABASE_URL: databaseUrl() });
      const apps = [start(origins.http, httpPort), start(origins.https, httpsAppPort)];
      try {
        await Promise.all(apps.map((app) => app.listening));
        await use(origins);
      } finally {
        proxy.close();
        proxy.closeAllConnections();
        await Promise.all(apps.map((app) => app.stop()));
      }
    },
    { scope: 'worker', timeout: 60_000 }
  ]
});

test.use({
  locale: 'en-US',
  ignoreHTTPSErrors: true,
  launchOptions: { args: ['--host-resolver-rules=MAP party.test 127.0.0.1'] }
});

/** Collects what must never happen, for all pages of a browser. */
function watch(context: BrowserContext) {
  const problems: string[] = [];
  const checks: Promise<void>[] = [];
  let referers = 0;
  context.on('request', (request) => {
    checks.push(
      request.allHeaders().then(({ referer }) => {
        if (!referer) return;
        referers++;
        // Fonts name the style sheet that asks for them, which is the same for everybody.
        const { pathname } = new URL(referer);
        const names =
          pathname !== '/' && !/^\/_app\/immutable\/assets\/[\w.-]+\.css$/.test(pathname);
        if (names) problems.push('a request names the page before it');
      })
    );
  });
  context.on('console', (message) => {
    // The browser also reports expected answers such as 404 as errors.
    if (/Content.Security.Policy|hydrat/i.test(message.text())) problems.push(message.text());
  });
  context.on('weberror', (error) => problems.push(error.error().message));
  context.on('dialog', (dialog) => {
    problems.push('a dialog opened');
    void dialog.dismiss();
  });
  return {
    async expectNothing() {
      await Promise.all(checks);
      expect(problems).toEqual([]);
      // Proves that the check sees something.
      expect(referers).toBeGreaterThan(0);
    }
  };
}

const answer = async (page: Page, name: string, status: string, note = '') => {
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel(status, { exact: true }).check();
  await page.getByLabel('Note').fill(note);
  await page.getByRole('button', { name: /Send response|Change response/ }).click();
};
const showsAnswer = async (page: Page, name: string, status: string) => {
  const row = responses(page);
  await expect(row.locator('strong')).toHaveText(name);
  await expect(row.locator('.status')).toHaveText(status);
};
/** The explanation has the focus, so screen readers also announce it without JavaScript. */
const usedNotice = async (page: Page) => {
  const notice = page.getByRole('status');
  await expect(notice).toContainText('This form has already been used to respond.');
  await expect(notice).toBeFocused();
};
const showsAddress = async (page: Page, address: string) => {
  await expect.poll(() => page.url() === address).toBe(true);
};

for (const kind of ['localhost', 'http', 'https'] as const) {
  test(`guest and host use their links on ${kind}`, async ({ browser, origins, baseURL }) => {
    const origin = kind === 'localhost' ? (baseURL ?? '') : origins[kind];
    const { invitation, hostLink } = await createEvent();

    const guest = await browser.newContext();
    const watched = watch(guest);
    const page = await guest.newPage();
    await page.goto(origin + invitation);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Summer party');
    await answer(page, 'Ada', 'Yes', 'I bring cake');
    await showsAddress(page, `${origin}${invitation}/reply`);
    await showsAnswer(page, 'Ada', 'Yes');

    await answer(page, 'Ada', 'Maybe');
    await showsAnswer(page, 'Ada', 'Maybe');
    const [cookie] = await guest.cookies(`${origin}${invitation}/reply`);
    expect(cookie).toMatchObject({
      name: 'response_token',
      path: invitation,
      httpOnly: true,
      sameSite: 'Lax',
      secure: kind === 'https'
    });
    // No other page receives the cookie.
    expect((await guest.cookies(origin)).map(({ name }) => name)).toEqual([]);

    // On another device, only the link of the guest leads to the response.
    const other = await browser.newContext();
    const otherWatched = watch(other);
    const next = await other.newPage();
    expect((await next.goto(`${origin}${invitation}/reply`))?.status()).toBe(404);
    await next.goto(`${origin}/r/${cookie?.value.split('.')[0]}`);
    await showsAddress(next, `${origin}${invitation}/reply`);
    await answer(next, 'Ada', 'No');
    await showsAnswer(next, 'Ada', 'No');
    await otherWatched.expectNothing();

    const host = await browser.newContext();
    const hostPage = await host.newPage();
    const hostWatched = watch(host);
    await hostPage.goto(origin + hostLink);
    await showsAddress(hostPage, `${origin}${invitation}/host`);
    await hostPage.getByRole('link', { name: 'Show the guest list' }).click();
    await showsAnswer(hostPage, 'Ada', 'No');
    await hostPage.getByRole('link', { name: 'Back to your event' }).click();
    await showsAddress(hostPage, `${origin}${invitation}/host`);
    // The language switch is the only form on this page.
    await hostPage.getByRole('button', { name: 'Deutsch' }).click();
    await expect(hostPage.getByRole('heading', { name: 'Antworten', exact: true })).toBeVisible();
    await showsAddress(hostPage, `${origin}${invitation}/host`);
    await hostWatched.expectNothing();
    await watched.expectNothing();
    await Promise.all([guest, other, host].map((context) => context.close()));
  });
}

test('going back and sending another name keeps the first response', async ({ page }) => {
  const { invitation, hostLink } = await createEvent();
  await page.goto(invitation);
  await answer(page, 'Ada', 'Yes');
  await showsAnswer(page, 'Ada', 'Yes');
  await page.goBack();
  await answer(page, 'Bob', 'No');
  await expect(page).toHaveURL(`${invitation}/reply`);

  await openGuests(page, hostLink);
  await expectRow(responses(page).last(), 'Ada', '', 'Yes');
});

test('a rejected form that appears again never leads to an earlier response', async ({ page }) => {
  const { invitation, hostLink } = await createEvent();
  await page.goto(invitation);
  await answer(page, ' ', 'Yes');
  await expect(page.getByLabel('Your name')).toHaveAccessibleDescription(/Enter your name/);
  const rejected = await page.locator('input[name=token]').inputValue();
  await answer(page, 'Ada', 'Yes');
  await showsAnswer(page, 'Ada', 'Yes');

  // Browsers show the rejected form again in different ways. What counts is its hidden field.
  await page.goto(invitation);
  await page.locator('input[name=token]').evaluate((field, value) => {
    (field as HTMLInputElement).value = value;
  }, rejected);
  await answer(page, 'Bob', 'No', 'Note of Bob');
  await usedNotice(page);
  await expect(page.getByLabel('Your name')).toHaveValue('Bob');
  await expect(page.getByLabel('No', { exact: true })).toBeChecked();
  await expect(page.getByLabel('Note')).toHaveValue('Note of Bob');
  await page.getByRole('button', { name: 'Send response' }).click();
  await showsAnswer(page, 'Bob', 'No');

  await openGuests(page, hostLink);
  await expect(responses(page)).toHaveCount(2);
  await expectRow(responses(page).filter({ hasText: 'Ada' }), 'Ada', '', 'Yes');
  await expectRow(responses(page).filter({ hasText: 'Bob' }).first(), 'Bob', 'Note of Bob', 'No');
});

test('an incomplete response keeps what the guest has entered', async ({ page }) => {
  const { invitation } = await createEvent();
  await page.goto(invitation);
  // Otherwise the browser itself would not send the form.
  await page.getByLabel('Your name').fill(' ');
  await page.getByLabel('Maybe').check();
  await page.getByLabel('Note').fill('I bring cake');
  await page.getByRole('button', { name: 'Send response' }).click();
  await expect(page.getByLabel('Your name')).toHaveAccessibleDescription(/Enter your name/);
  await expect(page.getByLabel('Maybe')).toBeChecked();
  await expect(page.getByLabel('Note')).toHaveValue('I bring cake');
  await answer(page, 'Ada', 'Maybe', 'I bring cake');
  await showsAnswer(page, 'Ada', 'Maybe');
});

test('two guests on one device never change the response of each other', async ({ context }) => {
  const { invitation, hostLink } = await createEvent();
  const [first, second] = [await context.newPage(), await context.newPage()];
  await first.goto(invitation);
  await answer(first, 'Beat', 'Yes');
  await showsAnswer(first, 'Beat', 'Yes');
  await second.goto(invitation);
  await answer(second, 'Cora', 'Maybe', 'Note of Cora');
  await showsAnswer(second, 'Cora', 'Maybe');

  // The first tab still shows Beat. An invalid form is no way to the response of Cora.
  await answer(first, ' ', 'No', 'Note of Beat');
  await expect(first.getByRole('heading')).toHaveText('Page not found');
  // Going back shows the response of Cora now, and nothing that was entered for Beat.
  await first.goBack();
  await showsAnswer(first, 'Cora', 'Maybe');
  await expect(first.getByLabel('Your name')).toHaveValue('Cora');
  await expect(first.getByLabel('Maybe')).toBeChecked();
  await expect(first.getByLabel('Note')).toHaveValue('Note of Cora');

  // A rejected new response stays a new one, also when somebody else responds in between.
  await first.goto(invitation);
  await answer(first, ' ', 'No');
  await expect(first.getByLabel('Your name')).toHaveAccessibleDescription(/Enter your name/);
  await second.goto(invitation);
  await answer(second, 'Dora', 'Yes');
  await showsAnswer(second, 'Dora', 'Yes');
  await answer(first, 'Emil', 'No');
  await showsAnswer(first, 'Emil', 'No');

  await openGuests(first, hostLink);
  const names = await responses(first).locator('strong').allTextContents();
  expect(names.sort()).toEqual(['Beat', 'Cora', 'Dora', 'Emil']);
  await expect(first.getByText('Note of Cora')).toBeVisible();
});

test('a form with far too much text is explained', async ({ page }) => {
  const { invitation } = await createEvent();
  await page.goto(invitation);
  // The scripts of the page set the attribute again when they arrive.
  if (test.info().project.use.javaScriptEnabled !== false) {
    await expect(page.locator('#svelte-announcer')).toHaveCount(1);
  }
  // Browsers respect the maximum, other programs may not.
  await page.getByLabel('Note').evaluate((field) => field.removeAttribute('maxlength'));
  await answer(page, 'Ada', 'Yes', 'x'.repeat(70_000));
  await expect(page.getByRole('heading')).toHaveText('Something went wrong');
  await expect(page.getByText('That was too much text.')).toBeVisible();
  await page.goto(invitation);
  await answer(page, 'Ada', 'Yes', 'x'.repeat(500));
  await showsAnswer(page, 'Ada', 'Yes');
});

test('code in a title, a name or a note is shown and never runs', async ({ page, context }) => {
  const watched = watch(context);
  const code = '</script><script>alert(1)</script><img src=x onerror=alert(2)>';
  const { invitation, hostLink } = await createEvent({ title: code, hostName: 'Kim' });
  await page.goto(invitation);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(code);
  await answer(page, code, 'Yes', code);
  await showsAnswer(page, code, 'Yes');
  await openGuests(page, hostLink);
  await showsAnswer(page, code, 'Yes');
  await expect(responses(page).locator('.detail')).toHaveText(code);
  await watched.expectNothing();
});

test('an unknown link is explained in both languages', async ({ page, context }) => {
  const watched = watch(context);
  for (const address of ['/h/unknown', '/r/unknown', '/e/unknown', '/e/unknown/host']) {
    await context.clearCookies();
    expect((await page.goto(address))?.status()).toBe(404);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB');
    await expect(page.getByRole('heading')).toHaveText('Page not found');
    await page.getByRole('button', { name: 'Deutsch' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'de-CH');
    // Only the browser history keeps the address of a secret link.
    await expect(page).toHaveURL(address.startsWith('/e/') ? address : '/');
    await page.goto(address);
    await expect(page.getByRole('heading')).toHaveText('Seite nicht gefunden');
  }
  await watched.expectNothing();
});
