import { expect } from 'vitest';
import ICAL from 'ical.js';

/** All properties that a file may have. Anything else came from a text of the host. */
const PROPERTIES = [
  ...['uid', 'sequence', 'dtstamp', 'dtstart', 'dtend', 'status'],
  ...['summary', 'location', 'description', 'url']
];

/**
 * Reads a calendar file with a parser that knows nothing about the app. Also checks what RFC 5545
 * demands of every file, because a parser forgives some of it.
 */
export function readCalendar(file: string) {
  expect(file.endsWith('\r\n')).toBe(true);
  const lines = file.slice(0, -2).split('\r\n');
  for (const line of lines) {
    // No stray line break, no control character, and no character that is cut into halves.
    expect(line).toMatch(/^[^\p{Cc}\p{Cs}]*$/u);
    expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  }

  const calendar = new ICAL.Component(ICAL.parse(file) as unknown[]);
  expect(calendar.name).toBe('vcalendar');
  expect(calendar.getAllProperties().map(({ name }) => name)).toEqual(['version', 'prodid']);
  expect(calendar.getAllSubcomponents().map(({ name }) => name)).toEqual(['vevent']);
  const event = calendar.getFirstSubcomponent('vevent');
  if (!event) throw new Error('The file has no event');
  expect(event.getAllSubcomponents()).toEqual([]);
  const properties = event.getAllProperties();
  const names = properties.map(({ name }) => name);
  expect(new Set(names).size).toBe(names.length);
  expect(names.filter((name) => !PROPERTIES.includes(name))).toEqual([]);
  // A parameter could change the meaning of a value.
  for (const property of properties) {
    expect(Object.keys((property.toJSON() as unknown[])[1] as object)).toEqual([]);
  }

  const text = (name: string) => event.getFirstPropertyValue(name)?.toString();
  const instant = (name: string) => {
    const value = event.getFirstPropertyValue(name);
    if (!(value instanceof ICAL.Time)) return undefined;
    // Any other zone would depend on the device.
    expect(value.zone).toBe(ICAL.Timezone.utcTimezone);
    return value.toJSDate().toISOString();
  };
  return {
    uid: text('uid'),
    sequence: Number(text('sequence')),
    changed: instant('dtstamp'),
    start: instant('dtstart'),
    end: instant('dtend'),
    status: text('status'),
    title: text('summary'),
    location: text('location'),
    description: text('description'),
    url: text('url')
  };
}
