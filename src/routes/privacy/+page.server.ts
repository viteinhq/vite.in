import { ACCESS_COOKIES } from '#lib/server/access.ts';
import { readConfig } from '#lib/server/config.ts';
import { CREATE_COOKIE } from '#lib/server/create-access.ts';
import { DRAFT_COOKIE } from '#lib/server/draft-form.ts';
import { DONE_COOKIE } from '#lib/server/host-page.ts';
import { INVITATION_LOCALE_COOKIE, LOCALE_COOKIE } from '#lib/server/locale.ts';
import type { PageServerLoad } from './$types';

/** Says what the app does, so it takes the settings and the names from where the app has them. */
export const load: PageServerLoad = () => {
  const { retentionDays, operator } = readConfig();
  return {
    retentionDays,
    operator,
    cookies: {
      ...ACCESS_COOKIES,
      draft: DRAFT_COOKIE,
      done: DONE_COOKIE,
      locale: LOCALE_COOKIE,
      invitationLocale: INVITATION_LOCALE_COOKIE,
      create: CREATE_COOKIE
    }
  };
};
