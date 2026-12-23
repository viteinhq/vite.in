import type { Locale } from '#lib/paraglide/runtime.js';

declare global {
  namespace App {
    interface Locals {
      /** The language of the answer, see `resolveLocale`. */
      locale: Locale;
    }
    interface PageData {
      locale: Locale;
    }
  }
}

export {};
