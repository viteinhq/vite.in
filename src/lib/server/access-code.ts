import { createHmac, scrypt, timingSafeEqual } from 'node:crypto';
import { cleanCode } from './config.ts';

// Access to something that needs a code from the operator. Nothing here knows about pages. Every
// purpose has a key of its own, so what proves access to one thing is worth nothing for another.

const MINUTE = 60_000;
const MAX_FAILURES = 20;
const FAILURES_COUNT_FOR = 60 * MINUTE;
const LOCKED_FOR = 15 * MINUTE;

/** Fixed, so that a proof stays valid after a restart. The code itself has to be long and random. */
const SALT = 'vitein access code';
/** Slows down everybody who tries to guess the code with the help of a proof. Takes 128 MB once. */
const COST = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };

const deriveKey = (purpose: string, code: string) =>
  new Promise<Buffer>((resolve, reject) => {
    scrypt(code, `${SALT}: ${purpose}`, 32, COST, (error, key) =>
      error ? reject(error) : resolve(key)
    );
  });

/** What comes of entering a text. While it is `locked`, nobody looks at the text. */
export type Entered = 'right' | 'wrong' | 'empty' | 'locked';

interface Options {
  /** What the code gives access to. Part of the key and of the signature. */
  purpose: string;
  code: string;
  /** How long a proof lasts, in milliseconds. */
  lifetime: number;
}

/** Derives the key, which takes a moment on purpose. So this belongs into the start of the app. */
export async function openAccessCode({ purpose, code, lifetime }: Options) {
  const cleaned = cleanCode(code);
  if (!cleaned) throw new Error('The access code is empty or too long');
  const key = await deriveKey(purpose, cleaned);
  const sign = (kind: 'code' | 'end', text: string) =>
    createHmac('sha256', key).update(`${purpose} ${kind} ${text}`).digest();
  const right = sign('code', cleaned);

  /** When the last failures were. The clock never jumps, unlike the one of the calendar. */
  let failures: number[] = [];
  let lockedUntil = 0;
  /** How long nobody can enter the code, in milliseconds. */
  const wait = () => Math.max(0, lockedUntil - performance.now());

  return {
    wait,

    /**
     * Compares a text with the code. Every attempt counts before the comparison, and no longer once
     * it was right. Nothing here waits for anything, so no attempts can overtake each other.
     */
    enter(text: string): Entered {
      if (wait() > 0) return 'locked';
      const entered = cleanCode(text);
      if (entered === '') return 'empty';
      const now = performance.now();
      failures = [...failures.filter((time) => now - time < FAILURES_COUNT_FOR), now];
      // A text that is too long for a code counts like every other wrong one.
      if (entered !== undefined && timingSafeEqual(sign('code', entered), right)) {
        failures.pop();
        return 'right';
      }
      if (failures.length >= MAX_FAILURES) {
        failures = [];
        lockedUntil = now + LOCKED_FOR;
      }
      return 'wrong';
    },

    /** Proves later that somebody has entered the code: when that ends, and a signature. */
    prove(): { value: string; maxAge: number } {
      const maxAge = Math.floor(lifetime / 1000);
      const end = String(Math.floor(Date.now() / 1000) + maxAge);
      return { value: `${end}.${sign('end', end).toString('base64url')}`, maxAge };
    },

    /** Whether this is a proof of this app, for this purpose and code, that has not ended. */
    accepts(value: string | undefined): boolean {
      const [, end = '', signature = ''] = /^(\d{1,12})\.([\w-]{43})$/.exec(value ?? '') ?? [];
      if (!end) return false;
      // As texts, because several of them stand for the same bytes.
      const expected = sign('end', end).toString('base64url');
      return (
        timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) &&
        Date.now() < Number(end) * 1000
      );
    }
  };
}

export type AccessCode = Awaited<ReturnType<typeof openAccessCode>>;
