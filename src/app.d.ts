import type { Locale } from '#lib/paraglide/runtime.js';
import type { Design } from '#lib/ui/themes.ts';

declare global {
  namespace App {
    interface Error {
      /** Too many requests compare names: after a page was opened, or after a form was sent. */
      comparing?: 'page' | 'form';
      /** A form of a household whose personal link is no longer valid. */
      personal?: 'ended';
    }
    interface Locals {
      /** The language of the answer, see `resolveLocale`. */
      locale: Locale;
    }
    interface PageData {
      locale: Locale;
      /** Whether invitations name the project at their end. The setting of the operator. */
      poweredBy: boolean;
      /** Set by pages that show one invitation. The frame around it then follows its template. */
      design?: Design;
    }
  }
}

export {};
