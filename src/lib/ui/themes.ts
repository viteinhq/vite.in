/** The templates of an invitation. `tokens.css` holds the values of each one under `data-theme`. */
export const THEMES = ['plakat', 'papiergarten', 'briefkarte'] as const;
export type Theme = (typeof THEMES)[number];

export const isTheme = (value: string): value is Theme =>
  (THEMES as readonly string[]).includes(value);

/** The template of an event. One that no longer exists becomes the first one. */
export const themeOf = (value: string): Theme => (isTheme(value) ? value : THEMES[0]);
