import tokens from '#lib/ui/tokens.css?raw';
import type { Design } from '#lib/ui/themes.ts';

// The pictures for chats have the same colours as the pages. `tokens.css` stays their only source.

/** The values of one rule. The rules of a design contain no braces inside of them. */
function valuesOf(selector: string): [string, string][] {
  const start = tokens.indexOf(`\n${selector} {`);
  if (start < 0) return [];
  const rule = tokens.slice(tokens.indexOf('{', start) + 1, tokens.indexOf('}', start));
  return [...rule.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map(([, name = '', value = '']) => [
    ...([name, value] as const)
  ]);
}

/** Reads the colours of a design by their names in `tokens.css`, without the dashes in front. */
export function colorsOf({ theme, variant }: Design): (name: string) => string {
  const values = new Map([
    ...valuesOf(`[data-theme='${theme}']`),
    ...valuesOf(`[data-theme='${theme}'][data-variant='${variant}']`),
    ...valuesOf(`[data-variant='${variant}'] [data-art='garden']`)
  ]);
  return function find(name): string {
    const value = values.get(`--${name}`);
    if (value === undefined) throw new Error(`tokens.css has no value for --${name}`);
    const other = /^var\(--([\w-]+)\)$/.exec(value)?.[1];
    return other ? find(other) : value;
  };
}
