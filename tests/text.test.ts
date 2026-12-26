import { expect, test } from 'vitest';
import { formFields, visibleText } from './text.ts';

test('a form keeps values with the signs of a tag', () => {
  // Svelte writes `>` as it is inside of an attribute.
  const form = `<form method="POST">
    <input type="hidden" name="key" value="a > b" />
    <input name="title" value="&lt;b>Party&lt;/b> &quot;50+&quot;" required />
    <input type="checkbox" name="maybe" value="1>0" checked />
    <input type="checkbox" name="late" value="x" />
    <select name="zone"><option value="a>b">A</option><option value="c>d" selected>C</option></select>
    <textarea name="text" placeholder="1 > 0">
One > two</textarea>
  </form>`;
  expect(formFields(form, 'key')).toEqual({
    ...{ key: 'a > b', title: '<b>Party</b> "50+"', maybe: '1>0' },
    ...{ zone: 'c>d', text: 'One > two' }
  });
});

test('the text of a page contains no attribute', () => {
  expect(visibleText('<p title="1 > 0">Hello <!-- "a" --><b>you</b></p>')).toBe(' Hello you ');
});
