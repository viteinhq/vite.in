import { printCard } from '#lib/server/print-card.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => printCard(event);
