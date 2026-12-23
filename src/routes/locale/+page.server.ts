import { error, redirect } from '@sveltejs/kit';
import { isLocale } from '#lib/paraglide/runtime.js';
import { readForm } from '#lib/server/body.ts';
import { rememberLocale } from '#lib/server/locale.ts';
import type { Actions, PageServerLoad } from './$types';

/** Returns the address when it belongs to this instance. A `blob:` address has its origin too. */
function ownAddress(value: unknown, origin: string): URL | undefined {
  if (typeof value !== 'string' || !URL.canParse(value, origin)) return undefined;
  const address = new URL(value, origin);
  const isWeb = address.protocol === 'http:' || address.protocol === 'https:';
  return isWeb && address.origin === origin ? address : undefined;
}

/** Nobody visits this address, it only receives the form. */
export const load: PageServerLoad = () => error(404);

export const actions: Actions = {
  /** Changes the language and returns to the page the form was sent from. */
  default: async (event) => {
    const form = await readForm(event.request);
    const locale = form.get('locale');
    const page = ownAddress(form.get('page'), event.url.origin);
    if (!isLocale(locale) || !page) error(400);

    rememberLocale(event, locale, page.pathname);
    // The full address, because a path such as `//example.com` would lead to another website.
    redirect(303, page.href);
  }
};
