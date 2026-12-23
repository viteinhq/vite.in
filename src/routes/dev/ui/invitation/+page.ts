import { error } from '@sveltejs/kit';
import { isTheme } from '#lib/ui/themes.ts';
import type { PageLoad } from './$types';

/** Shows one invitation as a guest would see it: `?theme=plakat`, with a long title `&long`. */
export const load: PageLoad = ({ url }) => {
  const theme = url.searchParams.get('theme') ?? '';
  if (!isTheme(theme)) error(404);
  return { theme, long: url.searchParams.has('long') };
};
