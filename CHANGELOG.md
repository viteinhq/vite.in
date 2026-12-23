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
- A database connection that is lost during the migration, or cannot be opened at all, is reported as such.
- Events only accept known IANA time zones.
- The Git hook stops the push when Git cannot read the commits, and works with coloured Git output. Run `pnpm run prepare` to update the hook.
- The checks also report visible text in the properties of components and settings that are read in unusual ways.
- The license check accepts `Apache-2.0 WITH LLVM-exception`. Other license exceptions are still rejected.
- Secret links for hosts (`/h/…`) and guests (`/r/…`) give access without an account. The database only stores their hash. A link sets a cookie for its event and leads to an address without the secret part.
- Guests respond to an invitation under `/e/…` and change their response. Hosts see all responses. Everything works without JavaScript. There is no page to create events yet.
- Every page sends a Content-Security-Policy that only allows own content. Every answer except the home page, `/healthz` and the files of the app also sends `Referrer-Policy: origin`, `Cache-Control: no-store` and `X-Robots-Tag: noindex`.
- Pages that do not exist and errors are explained in German and English.
- `docs/betrieb.md` contains an example configuration for a proxy that keeps secret links out of its log.
- Forms keep what a guest enters while the page is still loading. The name of a guest needs at least one visible character.
- On pages about an unknown address or a secret link that is not valid, the language switch leads to the home page.
- Each query waits at most 0.5 seconds for a lock and takes at most 2.5 seconds, so that all other events stay reachable. If the database does not answer at all, the app gives up each query after 2.75 seconds and opens a new connection. A request with several queries can wait several times.
- `docs/betrieb.md` explains why the app needs a direct connection to Postgres, without PgBouncer.
- `compose.yaml` keeps names and notes of guests out of the log of Postgres. Operators with their own database find the setting in `docs/betrieb.md`.
- The app processes no body of more than 64 KB, independent of `BODY_SIZE_LIMIT`. A larger form is answered with status 413 and an explanation in German or English. A body has to arrive within 30 seconds.
- When a form that has already been used to respond arrives with other content, nothing is stored. The guest sees an explanation and can send it again as a new response.
- Visits renew the cookies of a secret link at most once in 24 hours, except in the last two days before they end.
- A form always belongs to the response it was opened for, also when several guests share one device.
- A form that is not valid returns names and notes with at most twice their maximum length.
