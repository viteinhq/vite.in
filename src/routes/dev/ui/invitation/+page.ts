import { error } from '@sveltejs/kit';
import { designOf, isTheme } from '#lib/ui/themes.ts';
import type { PageLoad } from './$types';

/**
 * Shows one invitation as a guest would see it: `?theme=plakat`, in other colours `&variant=2`, with
 * a long title `&long` or with a highlight `&highlight=40`.
 */
export const load: PageLoad = ({ url }) => {
  const theme = url.searchParams.get('theme') ?? '';
  if (!isTheme(theme)) error(404);
  return {
    design: designOf(theme, Number(url.searchParams.get('variant') ?? 1)),
    long: url.searchParams.has('long'),
    highlight: url.searchParams.get('highlight') ?? undefined
  };
};
