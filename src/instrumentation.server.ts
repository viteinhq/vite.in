import { endUnfinishedRequests } from '#lib/server/body.ts';
import { readConfig } from '#lib/server/config.ts';
import { protectAnswers } from '#lib/server/headers.ts';
import { stopApp, stopOnUnexpectedErrors } from '#lib/server/log.ts';

// SvelteKit runs this file before any other code.
stopOnUnexpectedErrors();
protectAnswers();
endUnfinishedRequests();

// That is also before the Node adapter reads ORIGIN, PORT and BODY_SIZE_LIMIT. So a wrong setting
// always ends in our own message.
try {
  readConfig();
} catch (error) {
  stopApp(error instanceof Error ? error.message : 'The settings could not be read');
}
