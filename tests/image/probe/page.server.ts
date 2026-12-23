import type { RequestEvent } from '@sveltejs/kit';

export const load = ({ url }: RequestEvent) => ({ link: new URL('/e/example', url).href });

export const actions = {
  default: async ({ request }: RequestEvent) => {
    const name = (await request.formData()).get('name');
    return { length: typeof name === 'string' ? name.length : 0 };
  }
};
