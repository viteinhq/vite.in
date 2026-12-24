/** The templates of an invitation. `tokens.css` holds the values of each one under `data-theme`. */
export const THEMES = ['plakat', 'papiergarten', 'briefkarte'] as const;
export type Theme = (typeof THEMES)[number];

/** The sets of colours that every template has. `tokens.css` holds them under `data-variant`. */
export const VARIANTS = [1, 2, 3] as const;
export type Variant = (typeof VARIANTS)[number];

/** How an invitation looks: a template in one of its own sets of colours. */
export interface Design {
  theme: Theme;
  variant: Variant;
}

export const isTheme = (value: string): value is Theme =>
  (THEMES as readonly string[]).includes(value);

export const isVariant = (value: number): value is Variant =>
  (VARIANTS as readonly number[]).includes(value);

/** Reads a set of colours from a form. Undefined for everything that no form of the app sends. */
export const parseVariant = (value: string): Variant | undefined =>
  VARIANTS.find((variant) => String(variant) === value);

/** The design of an event. When one part of it no longer exists, the first one takes its place. */
export const designOf = (theme: string, variant: number): Design =>
  isTheme(theme) && isVariant(variant)
    ? { theme, variant }
    : { theme: THEMES[0], variant: VARIANTS[0] };
