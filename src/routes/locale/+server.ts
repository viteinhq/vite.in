import { error, redirect } from '@sveltejs/kit';
import { isLocale } from '#lib/paraglide/runtime.js';
import { rememberLocale } from '#lib/server/locale.ts';
import type { RequestHandler } from './$types';

/** Returns the address when it belongs to this instance. */
function ownAddress(value: unknown, origin: string): URL | undefined {
  if (typeof value !== 'string' || !URL.canParse(value, origin)) return undefined;
  const address = new URL(value, origin);
  return address.origin === origin ? address : undefined;
}

/** Changes the language with a plain form and returns to the page it was sent from. */
export const POST: RequestHandler = async (event) => {
  const form = await event.request.formData().catch(() => undefined);
  const locale = form?.get('locale');
  const page = ownAddress(form?.get('page'), event.url.origin);
  if (!isLocale(locale) || !page) error(400);

  rememberLocale(event, locale, page.pathname);
  // The full address, because a path such as `//example.com` would lead to another website.
  redirect(303, page.href);
};
