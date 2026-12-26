/** Where a tag ends. Inside of an attribute, `>` is part of its value. */
function endOfTag(part: string): number {
  const found = /^(?:[^>"]|"[^"]*")*>/.exec(part);
  return found ? found[0].length - 1 : part.indexOf('>');
}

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
    const isComment = part.startsWith('!--');
    const end = isComment ? part.indexOf('>') : endOfTag(part);
    if (!isScript) text += (isComment ? '' : ' ') + part.slice(end + 1);
  }
  return text.replace(/\s+/g, ' ');
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const decoded = (text: string) =>
  text.replace(/&(amp|lt|gt|quot|#39);/g, (_, name: string) => ENTITIES[name] ?? '');

/**
 * What a browser would send for the form with this field, if nobody changed anything. Of several
 * fields with the same name, the last one counts.
 */
export function formFields(html: string, field: string): Record<string, string> {
  const form = html
    .split('<form')
    .map((part) => part.split('</form')[0] ?? '')
    .find((part) => part.includes(`name="${field}"`));
  if (form === undefined) throw new Error(`No form has the field ${field}`);
  const fields: Record<string, string> = {};
  let select = '';
  for (const part of form.split('<').slice(1)) {
    const end = endOfTag(part);
    const tag = part.slice(0, end);
    const attribute = (name: string) => {
      const found = new RegExp(`\\s${name}(?:="([^"]*)")?(?=[\\s/]|$)`).exec(tag);
      return found ? decoded(found[1] ?? '') : undefined;
    };
    const name = attribute('name') ?? '';
    if (/^select\b/.test(tag)) select = name;
    else if (/^option\b/.test(tag) && attribute('selected') !== undefined) {
      fields[select] = attribute('value') ?? '';
    } else if (/^textarea\b/.test(tag)) {
      // A browser leaves out the first line break.
      fields[name] = decoded(part.slice(end + 1)).replace(/^\n/, '');
    } else if (/^input\b/.test(tag) && name) {
      const isChoice = ['checkbox', 'radio'].includes(attribute('type') ?? '');
      if (!isChoice || attribute('checked') !== undefined) fields[name] = attribute('value') ?? '';
    }
  }
  return fields;
}
