import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, url }) => {
  // Reading the path runs this again on every navigation: an invitation has its own language.
  void url.pathname;
  return { locale: locals.locale };
};
