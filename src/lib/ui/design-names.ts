import { m } from '#lib/paraglide/messages.js';
import type { Theme } from './themes.ts';

export const THEME_NAMES: Record<Theme, () => string> = {
  plakat: m.design_plakat,
  papiergarten: m.design_papiergarten,
  briefkarte: m.design_briefkarte
};
/** In the order of the variants. */
export const COLOR_NAMES: Record<Theme, (() => string)[]> = {
  plakat: [m.design_plakat_1, m.design_plakat_2, m.design_plakat_3],
  papiergarten: [m.design_papiergarten_1, m.design_papiergarten_2, m.design_papiergarten_3],
  briefkarte: [m.design_briefkarte_1, m.design_briefkarte_2, m.design_briefkarte_3]
};
