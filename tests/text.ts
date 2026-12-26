/**
 * The text of a page as somebody reads it, without tags, comments and scripts. Goes through the page
 * from tag to tag. Only for pages of the app in tests: it makes no foreign text safe.
 */
export function visibleText(html: string): string {
  const [first = '', ...parts] = html.split('<');
  let text = first;
  let isScript = false;
  for (const part of parts) {
    if (part.startsWith('/script')) isScript = false;
    if (isScript) continue;
    isScript = part.startsWith('script');
    // Svelte marks places with comments, also in the middle of a sentence.
    const between = part.startsWith('!--') ? '' : ' ';
    if (!isScript) text += between + part.slice(part.indexOf('>') + 1);
  }
  return text.replace(/\s+/g, ' ');
}
