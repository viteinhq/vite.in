import type { RequestEvent } from '@sveltejs/kit';
import { invitationId, matchLocale } from '#lib/locale.ts';
import { baseLocale, isLocale, type Locale } from '#lib/paraglide/runtime.js';
import { getDatabase } from './db/client.ts';
import { findEventLocale } from './db/events.ts';
import { describeDatabaseError } from './db/migrate.ts';

/** What the visitor chose for all pages except invitations. */
export const LOCALE_COOKIE = 'locale';
/** What a guest chose for one invitation. Its path keeps it away from all others. */
export const INVITATION_LOCALE_COOKIE = 'invitation_locale';

/** Browsers do not keep cookies any longer. */
const MAX_AGE = 400 * 24 * 60 * 60;

/** Finds the best translation for an `Accept-Language` header. */
export function preferredLocale(header: string | null): Locale | undefined {
  return (header ?? '')
    .split(',')
    .map((entry) => {
      const [tag = '', ...parameters] = entry.split(';').map((part) => part.trim());
      const quality = parameters.find((parameter) => parameter.startsWith('q='));
      return { locale: matchLocale(tag), quality: quality ? Number(quality.slice(2)) : 1 };
    })
    .filter(({ quality }) => quality > 0)
    .sort((a, b) => b.quality - a.quality)
    .find(({ locale }) => locale)?.locale;
}

/** The language the host chose. Undefined when the event or a translation does not exist. */
async function eventLocale(publicId: string): Promise<Locale | undefined> {
  try {
    return matchLocale((await findEventLocale(getDatabase(), publicId)) ?? '');
  } catch (error) {
    // The language alone is no reason to fail, not even the error page would appear.
    console.error(`The language of an event is unknown (${describeDatabaseError(error)})`);
    return undefined;
  }
}

/** Decides in which language a request is answered. */
export async function resolveLocale({ cookies, request, url }: RequestEvent): Promise<Locale> {
  const publicId = invitationId(url.pathname);
  if (publicId) {
    const chosen = cookies.get(INVITATION_LOCALE_COOKIE);
    const locale = isLocale(chosen) ? chosen : await eventLocale(publicId);
    if (locale) return locale;
  }
  const chosen = cookies.get(LOCALE_COOKIE);
  if (isLocale(chosen)) return chosen;
  return preferredLocale(request.headers.get('accept-language')) ?? baseLocale;
}

/** Remembers the choice for one invitation or, on any other page, for all other pages. */
export function rememberLocale({ cookies, url }: RequestEvent, locale: Locale, pathname: string) {
  const publicId = invitationId(pathname);
  cookies.set(publicId ? INVITATION_LOCALE_COOKIE : LOCALE_COOKIE, locale, {
    path: publicId ? `/e/${publicId}` : '/',
    maxAge: MAX_AGE,
    httpOnly: true,
    sameSite: 'lax',
    secure: url.protocol === 'https:'
  });
}
