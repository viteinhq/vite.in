import type { RequestEvent } from '@sveltejs/kit';
import { openAccessCode, type AccessCode, type Entered } from './access-code.ts';

// Who may create an event. Everything that creates one asks here. An event that exists belongs to
// whoever has its link, and never needs this.

export const CREATE_COOKIE = 'create_access';
/** Never changes: every proof that is on its way depends on it. */
export const CREATE_PURPOSE = 'create events';
const LIFETIME = 30 * 24 * 60 * 60 * 1000;

let access: AccessCode | 'everybody' | undefined;

/** Belongs into the start of the app. Without a code, everybody may create events. */
export async function openCreateAccess(code: string | undefined): Promise<void> {
  access = code
    ? await openAccessCode({ purpose: CREATE_PURPOSE, code, lifetime: LIFETIME })
    : 'everybody';
}

function current(): AccessCode | 'everybody' {
  // Never open by mistake.
  if (!access) throw new Error('The access to new events has not been set up');
  return access;
}

/** Whether this visitor may create an event: nobody needs a code, or they have entered it. */
export function mayCreate({ cookies }: RequestEvent): boolean {
  const gate = current();
  return gate === 'everybody' || gate.accepts(cookies.get(CREATE_COOKIE));
}

/** For how many minutes nobody can enter the code. */
export function createWait(): number {
  const gate = current();
  return gate === 'everybody' ? 0 : Math.ceil(gate.wait() / 60_000);
}

/** Compares what a visitor has entered. Once it is right, their device remembers that for 30 days. */
function enterCreateCode({ cookies, url }: RequestEvent, form: FormData): Entered {
  const gate = current();
  if (gate === 'everybody') return 'right';
  const code = form.get('code');
  const entered = gate.enter(typeof code === 'string' ? code : '');
  if (entered === 'right') {
    const { value, maxAge } = gate.prove();
    cookies.set(CREATE_COOKIE, value, {
      path: '/',
      maxAge,
      httpOnly: true,
      sameSite: 'lax',
      secure: url.protocol === 'https:'
    });
  }
  return entered;
}

/**
 * Compares the code of a form. Undefined when it is right, and otherwise the problem and the status
 * of the answer. Neither ever contains what somebody has entered.
 */
export function codeProblem(event: RequestEvent, form: FormData) {
  const entered = enterCreateCode(event, form);
  if (entered === 'right') return undefined;
  return { status: entered === 'locked' ? 429 : 400, code: entered };
}
