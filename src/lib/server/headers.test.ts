import { expect, test } from 'vitest';
import { protectAnswer } from '#lib/server/headers.ts';

test.each([
  ['/e/id', true],
  ['/e', true],
  ['/h/token/more', true],
  ['/r/token', true],
  // The router decodes addresses, so this is the same page.
  ['/%68/token', true],
  ['/h/%ff', true],
  ['/', false],
  ['/healthz', false],
  ['/locale', false],
  ['/x/e/id', false]
])('%s is private: %s', (pathname, isPrivate) => {
  const headers = new Headers({ 'cache-control': 'private' });
  protectAnswer(headers, pathname);
  expect(Object.fromEntries(headers)).toEqual(
    isPrivate
      ? { 'cache-control': 'no-store', 'referrer-policy': 'origin', 'x-robots-tag': 'noindex' }
      : { 'cache-control': 'private' }
  );
});

test('a page without a policy may not load anything', () => {
  const page = new Headers({ 'content-type': 'text/html; charset=utf-8' });
  protectAnswer(page, '/');
  expect(page.get('content-security-policy')).toBe("default-src 'none'; frame-ancestors 'none'");

  const other = new Headers({
    'content-type': 'text/html',
    'content-security-policy': "default-src 'self'"
  });
  protectAnswer(other, '/');
  expect(other.get('content-security-policy')).toBe("default-src 'self'");
});
