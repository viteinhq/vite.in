import { page } from '$app/state';
import { overwriteGetLocale } from '#lib/paraglide/runtime.js';

// The server decides. Because `page` is reactive, all texts follow when the language changes.
overwriteGetLocale(() => page.data.locale);
