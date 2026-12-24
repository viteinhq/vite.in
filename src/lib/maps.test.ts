import { expect, test } from 'vitest';
import { mapLinks } from './maps.ts';

test('an address leads to two maps, on one line and with every character', () => {
  const links = mapLinks('Gasse 1 & 2,\n\n 8000 Zürich?#x=<y> ');
  expect(links.map(({ service }) => service)).toEqual(['Google Maps', 'OpenStreetMap']);
  const [google, osm] = links.map(({ href }) => new URL(href));
  expect(google?.origin + (google?.pathname ?? '')).toBe('https://www.google.com/maps/search/');
  expect(osm?.origin + (osm?.pathname ?? '')).toBe('https://www.openstreetmap.org/search');
  for (const url of [google, osm]) {
    expect(url?.searchParams.get('query')).toBe('Gasse 1 & 2, 8000 Zürich?#x=<y>');
    expect(url?.hash).toBe('');
  }
});
