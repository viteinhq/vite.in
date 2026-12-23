import { locales, type Locale } from '#lib/paraglide/runtime.js';

const language = (tag: string) => tag.split(/[-_]/)[0]?.toLowerCase();

/** Finds our translation for a language tag. The region does not matter: `de-AT` gets `de-CH`. */
export function matchLocale(tag: string): Locale | undefined {
  return locales.find((locale) => language(locale) === language(tag));
}

/** The name of the language in that language, such as `Deutsch`. */
export function languageName(locale: Locale): string {
  const code = new Intl.Locale(locale).language;
  return new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code;
}

/**
 * Returns the public ID when the address belongs to an invitation, so to what guests see.
 * The pages of the host below `/e/{public_id}/host` follow the language of the host instead.
 */
export function invitationId(pathname: string): string | undefined {
  return /^\/e\/([\w-]+)(?!\/host(?:\/|$))(?:\/|$)/.exec(pathname)?.[1];
}
