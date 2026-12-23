# Changelog

## Unreleased

- Project setup: specifications, decisions and security process.
- App skeleton with SvelteKit 3 and the commands `pnpm check:quick` and `pnpm check`, which also run on every pull request.
- Security checks on every pull request and weekly: secrets, vulnerable dependencies, static analysis and, once there is one, the Docker image.
- A Git hook searches for secrets before every push. It needs gitleaks. It is installed as a copy, so that a checked-out branch cannot run its own hooks.
- New dependency versions are installed only after seven days.
- `pnpm check` verifies that workflows follow the security rules and that the documentation matches the code.
- The app needs Postgres and `DATABASE_URL`. It creates and updates the database schema at every start, and does not start if that fails.
- The app needs `ORIGIN`, the public address of the instance. Before it starts, it checks the settings in the table of `docs/betrieb.md` and explains what is wrong.
- `GET /healthz` reports whether the database is reachable. The app survives a restart of Postgres.
- A Docker image that runs on any domain, without root rights, and `compose.yaml` to start it together with Postgres.
- The app speaks German and English. Every page has a language switch that works without JavaScript. Invitations appear in the language of the event first.
- `pnpm check:quick` reports missing translations, visible text in the markup and the letter ß in German texts.
- The app rejects requests whose address does not match `ORIGIN`.
- Unexpected errors are logged with their kind, database code and place in the code, never with their message or data.
- An unexpected error outside of a request is logged in the same way, then the app ends with exit code 1.
- A database connection that is lost during the migration is reported as such.
- Events only accept known IANA time zones.
- The Git hook stops the push when Git cannot read the commits, and works with coloured Git output. Run `pnpm run prepare` to update the hook.
- The checks also report visible text in the properties of components and settings that are read in unusual ways.
- The license check accepts `Apache-2.0 WITH LLVM-exception`. Other license exceptions are still rejected.
- A design system: components, colours for light and dark mode, and three templates for invitations. The app delivers all fonts itself, an invitation loads only those of its template. The image contains the font licenses.
- Forms keep everything that a guest enters before the scripts have arrived.
- A select whose value is not among its options starts empty, with and without JavaScript.
- The dialog starts on the button that cancels. Invitations are printed with their background colours.
- `pnpm check:quick` reports colours outside of `src/lib/ui/tokens.css`, and the tests calculate the contrast of all colours.
- During development, `/dev/ui` shows all components. It is not part of the image.
- The license check accepts `OFL-1.1` for the four fonts of the app, and for nothing else.
