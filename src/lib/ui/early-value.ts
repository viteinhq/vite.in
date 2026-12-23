import { browser } from '$app/env';

/**
 * What a field already contains when Svelte takes over a page of the server, else undefined.
 * Somebody may have used the field before the scripts arrived. Svelte keeps that by itself for
 * inputs, but in a select and in a cleared text area it would restore the value of the server.
 */
export function earlyValue(id: string): string | undefined {
  if (!browser) return undefined;
  const field = document.getElementById(id);
  return field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement
    ? field.value
    : undefined;
}
