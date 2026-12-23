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
