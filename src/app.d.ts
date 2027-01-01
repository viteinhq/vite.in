import type { Locale } from '#lib/paraglide/runtime.js';
import type { Design } from '#lib/ui/themes.ts';

declare global {
  namespace App {
    interface Error {
      /** Why the server cannot answer at the moment, when it is not another change of the event. */
      busy?: 'comparing';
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
