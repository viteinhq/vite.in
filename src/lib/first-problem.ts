/**
 * Compares fields with the first one that needs a correction, in the order of the page. It gets the
 * focus, so that it is visible and announced, also without JavaScript.
 */
export function firstProblem<Name extends string>(
  order: readonly Name[],
  problems: Partial<Record<Name, unknown>> | undefined
): (name: Name) => boolean {
  const first = order.find((name) => problems?.[name]);
  return (name) => name === first;
}

/**
 * Moves the field with the focus, its label and its message into the window. Only for browsers that
 * do not know the CSS property for that, see `base.css`.
 */
export function showProblem(form: HTMLFormElement): void {
  if (CSS.supports('scroll-initial-target: nearest')) return;
  // A field for a date has fields inside. The outer one comes first and has the message.
  const problem = form.querySelector('[data-field]:has([autofocus])');
  if (!problem) return;
  // The browser moves the focus around the same time, and has the last word otherwise.
  setTimeout(() => {
    const { top, bottom } = problem.getBoundingClientRect();
    if (top < 0 || bottom > innerHeight) problem.scrollIntoView({ block: 'center' });
  });
}
