import { browser } from '$app/env';

/**
 * Compares fields with the first one that needs a correction, in the order of the page. It gets the
 * focus, so that it is visible and announced, also without JavaScript.
 *
 * Only the server asks for the focus. The attribute stays in the page, and the browser follows it on
 * its own. Svelte would ask once more when the scripts arrive, and by then somebody may already have
 * clicked beside the field or read on.
 */
export function firstProblem<Name extends string>(
  order: readonly Name[],
  problems: Partial<Record<Name, unknown>> | undefined
): (name: Name) => boolean {
  const first = order.find((name) => problems?.[name]);
  return (name) => !browser && name === first;
}

/**
 * Moves the first field with a problem, its label and its message into the window. Only for browsers
 * that do not know the CSS property for that, see `base.css`.
 *
 * Nothing moves once somebody works in another field, or when the page does not stand at the top:
 * there, either the browser has scrolled for the focus or the visitor has. What this cannot notice
 * is typing in the field itself, and scrolling that ended exactly at the top again. In both cases the
 * message still comes into the window.
 */
export function showProblem(form: HTMLFormElement): void {
  if (CSS.supports('scroll-initial-target: nearest')) return;
  const field = form.querySelector('[data-field] [autofocus]');
  // A field for a date has fields inside. The outer one comes first and has the message.
  const problem = form.querySelector('[data-field]:has([autofocus])');
  if (!field || !problem) return;
  // The browser moves the focus around the same time, and has the last word otherwise.
  setTimeout(() => {
    const { activeElement, body } = document;
    if (activeElement !== field && activeElement !== body) return;
    if (scrollY !== 0 || field.getBoundingClientRect().top >= innerHeight) return;
    if (problem.getBoundingClientRect().bottom > innerHeight) {
      problem.scrollIntoView({ block: 'center' });
    }
  });
}
