import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { openAccessCode } from '#lib/server/access-code.ts';

const CODE = 'an invented code';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const LIFETIME = 30 * DAY;

const open = (code = CODE, purpose = 'test') =>
  openAccessCode({ purpose, code, lifetime: LIFETIME });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('a proof of access', () => {
  test('contains nothing but its end and a signature, and lasts as long as it says', async () => {
    const access = await open();
    const { value, maxAge } = access.prove();
    expect(maxAge).toBe(30 * 24 * 60 * 60);
    expect(value).toMatch(/^\d{10}\.[\w-]{43}$/);
    expect(Number(value.split('.')[0])).toBe(Math.floor(Date.now() / 1000) + maxAge);

    expect(access.accepts(value)).toBe(true);
    vi.advanceTimersByTime(LIFETIME - 1000);
    expect(access.accepts(value)).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(access.accepts(value)).toBe(false);
  });

  test('is not valid with another end, another signature or anything else', async () => {
    const access = await open();
    const { value } = access.prove();
    const [end = '', signature = ''] = value.split('.');
    const last = signature.at(-1) ?? '';
    for (const changed of [
      undefined,
      '',
      '.',
      end,
      signature,
      `${Number(end) + 1}.${signature}`,
      `${Number(end) - 1}.${signature}`,
      `0${value}`,
      `${value}.`,
      `${value}=`,
      ` ${value}`,
      `${end}.${signature.toLowerCase()}`,
      `${end}.${signature.slice(0, -1)}`,
      // The last letter also has bits that mean nothing.
      ...['A', 'B', 'C', 'D', 'E'].flatMap((letter) =>
        letter === last ? [] : [`${end}.${signature.slice(0, -1)}${letter}`]
      ),
      `Infinity.${signature}`,
      `${end}.${'🎉'.repeat(43)}`,
      `${end}.${'é'.repeat(43)}`
    ]) {
      expect(access.accepts(changed)).toBe(false);
    }
  });

  test('stays valid after a restart, but not with another code or for another purpose', async () => {
    const { value } = (await open()).prove();
    expect((await open()).accepts(value)).toBe(true);
    expect((await open(`${CODE}.`)).accepts(value)).toBe(false);
    expect((await open(CODE, 'other')).accepts(value)).toBe(false);
  });
});

describe('entering the code', () => {
  test('accepts only the code itself, whatever spaces stand around it', async () => {
    const access = await open('Gl\u00fchw\u00fcrmchen 12');
    for (const right of ['Gl\u00fchw\u00fcrmchen 12', '  Glu\u0308hwu\u0308rmchen 12\t']) {
      expect(access.enter(right)).toBe('right');
    }
    for (const wrong of [
      'gl\u00fchw\u00fcrmchen 12',
      'Gl\u00fchw\u00fcrmchen',
      'x'.repeat(100_000)
    ]) {
      expect(access.enter(wrong)).toBe('wrong');
    }
  });

  test('is not possible for a quarter of an hour after 20 failures, then it counts anew', async () => {
    const access = await open();
    for (let round = 0; round < 2; round++) {
      for (let failure = 1; failure <= 20; failure++) {
        expect(access.wait()).toBe(0);
        expect(access.enter('wrong')).toBe('wrong');
      }
      expect(access.wait()).toBe(15 * MINUTE);
      expect(access.enter(CODE)).toBe('locked');
      vi.advanceTimersByTime(15 * MINUTE - 1);
      // Trying again does not make it longer.
      expect(access.enter('wrong')).toBe('locked');
      expect(access.wait()).toBe(1);
      vi.advanceTimersByTime(1);
    }
    expect(access.enter(CODE)).toBe('right');
  });

  test('counts neither an empty text nor the right code', async () => {
    const access = await open();
    for (let failure = 1; failure <= 19; failure++) access.enter('wrong');
    for (let time = 1; time <= 30; time++) {
      expect(access.enter('')).toBe('empty');
      expect(access.enter(' \n ')).toBe('empty');
      expect(access.enter(CODE)).toBe('right');
    }
    expect(access.enter('wrong')).toBe('wrong');
    expect(access.enter(CODE)).toBe('locked');
  });

  test('forgets a failure after an hour', async () => {
    const access = await open();
    for (let failure = 1; failure <= 10; failure++) access.enter('wrong');
    vi.advanceTimersByTime(30 * MINUTE);
    for (let failure = 1; failure <= 9; failure++) access.enter('wrong');
    vi.advanceTimersByTime(30 * MINUTE);
    for (let failure = 1; failure <= 10; failure++) expect(access.enter('wrong')).toBe('wrong');
    expect(access.enter(CODE)).toBe('right');
    expect(access.enter('wrong')).toBe('wrong');
    expect(access.enter(CODE)).toBe('locked');
  });

  test('stays locked for the same time when somebody sets the clock', async () => {
    const access = await open();
    const { value } = access.prove();
    for (let failure = 1; failure <= 20; failure++) access.enter('wrong');
    vi.setSystemTime(Date.now() - 365 * DAY);
    expect(access.wait()).toBe(15 * MINUTE);
    // Somebody with access does not notice any of this.
    expect(access.accepts(value)).toBe(true);
  });
});
