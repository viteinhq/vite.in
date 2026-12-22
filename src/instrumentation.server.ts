import { readConfig } from '#lib/server/config.ts';

// SvelteKit runs this file before any other code, also before the Node adapter reads ORIGIN, PORT
// and BODY_SIZE_LIMIT. So a wrong setting always ends in our own message.
try {
  readConfig();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'The settings could not be read');
  process.exit(1);
}
