/** The maps that an invitation links to. Only a click leads there, no page of ours loads them. */
export function mapLinks(address: string): { service: string; href: string }[] {
  const query = address
    .split('\n')
    .map((line) => line.trim().replace(/,$/, ''))
    .filter(Boolean)
    .join(', ');
  return [
    {
      service: 'Google Maps',
      href: `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query }).toString()}`
    },
    {
      service: 'OpenStreetMap',
      href: `https://www.openstreetmap.org/search?${new URLSearchParams({ query }).toString()}`
    }
  ];
}
