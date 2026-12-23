import { expect, test } from 'vitest';
import { addMissingPolicy, isPublicAddress } from '#lib/server/headers.ts';

test.each([
  ['/', true],
  ['/?a=/h/token', true],
  ['/healthz', true],
  ['/_app/immutable/start.js', true],
  ['/e/id', false],
  ['/h/token', false],
  ['//h/token', false],
  ['/H/token', false],
  ['/nothing', false],
  ['/_app/../h/token', false],
  ['/_app/%2e%2e/h/token', false],
  ['https://party.example/h/token', false],
  ['*', false],
  [undefined, false]
])('%s is public: %s', (address, expected) => {
  expect(isPublicAddress(address)).toBe(expected);
});

test('a page without a policy may not load anything', () => {
  const page = new Headers({ 'content-type': 'text/html; charset=utf-8' });
  addMissingPolicy(page);
  expect(page.get('content-security-policy')).toBe("default-src 'none'; frame-ancestors 'none'");

  const other = new Headers({
    'content-type': 'text/html',
    'content-security-policy': "default-src 'self'"
  });
  addMissingPolicy(other);
  expect(other.get('content-security-policy')).toBe("default-src 'self'");

  const text = new Headers({ 'content-type': 'text/plain' });
  addMissingPolicy(text);
  expect(text.has('content-security-policy')).toBe(false);
});
