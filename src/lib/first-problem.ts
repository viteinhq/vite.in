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
 * Moves the first field with a problem, its label and its message into the window. Only for browsers
 * that do not know the CSS property for that, see `base.css`, and only while nobody has used the
 * page. Browsers scroll for the focus, too, but not when the field is in the window at the top. So
 * only there it is certain that nobody has scrolled.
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
