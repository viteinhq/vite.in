import type { Design } from '#lib/ui/themes.ts';

// The pictures without text. They apply while an event has none of its own. `ready-previews.test.ts`
// makes sure that they still look like the templates.

const files = import.meta.glob<string>('./ready-previews/*.jpg', {
  eager: true,
  query: '?url',
  import: 'default'
});

/** The address of the picture, which belongs to the files of the app. */
export function readyPreview({ theme, variant }: Design): string {
  const file = files[`./ready-previews/${theme}-${variant}.jpg`];
  if (!file) throw new Error('A template has no picture for chats');
  return file;
}
