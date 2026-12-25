/** Matches a field that somebody has used, also before the scripts arrived. */
const USED = ':user-valid, :user-invalid';

const isUsed = (field: Element) => field.matches(USED) || field === document.activeElement;

/**
 * Whether a field still shows what the server has sent, because neither the visitor nor the browser
 * has filled in the form. When this cannot be decided, the answer is no.
 */
export async function isUntouched(field: HTMLSelectElement): Promise<boolean> {
  const [visit] = performance.getEntriesByType('navigation');
  const type = visit instanceof PerformanceNavigationTiming ? visit.type : undefined;
  // After going back, browsers fill in what the form contained before.
  if (type !== 'navigate' && type !== 'reload') return false;
  if (type === 'reload') {
    // Some browsers do the same now, at the end of loading. Others show an empty form.
    if (document.readyState !== 'complete') {
      await new Promise((resolve) => addEventListener('load', resolve, { once: true }));
    }
    await new Promise((resolve) => setTimeout(resolve));
    // One radio button of a group is always chosen, and a checkbox always has a value.
    const texts = field.form?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      'input:not([type=hidden], [type=number], [type=radio], [type=checkbox]), textarea'
    );
    // Nobody has entered these texts since the reload, so the browser has.
    if ([...(texts ?? [])].some((input) => input.value && !isUsed(input))) return false;
  }
  return !isUsed(field);
}
