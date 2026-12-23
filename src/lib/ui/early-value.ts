import { browser } from '$app/env';

/**
 * Somebody may use a field before the scripts arrive. Call this in the script of a component, so
 * that the field keeps its caret and its selection when Svelte takes over.
 *
 * Svelte then removes the `value` attribute of the server. A field that nobody has changed yet
 * would lose its value with it, get it back, and end up with the caret behind the text.
 */
export function keepEarlyInput(id: string): void {
  if (!browser) return;
  const field = document.getElementById(id);
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
  // The same value does not move the caret, but from now on it is independent of the attribute.
  const { value } = field;
  field.value = value;
}

/**
 * What a field already contains when Svelte takes over a page of the server, else undefined.
 * Svelte keeps that by itself for inputs, but in a select and in a cleared text area it would
 * restore the value of the server.
 */
export function earlyValue(id: string): string | undefined {
  if (!browser) return undefined;
  const field = document.getElementById(id);
  return field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement
    ? field.value
    : undefined;
}
