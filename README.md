# vite.in

Invitations without accounts. Self-hostable, no tracking, guest data deletes itself.

**Status:** in development. We are testing private parties on an instance of our own. There is no supported version yet, so expect changes, and keep backups if you try it yourself.

## Run it

[docs/betrieb.md](docs/betrieb.md) describes everything from an empty server to the first update: HTTPS, the access code for creating events, backups and how to restore them. It is in German for now.

In short, it requires Docker. Set `ORIGIN` and `POSTGRES_PASSWORD` in a file named `.env`, and `CREATE_CODE`, so that only people with this code create events. Then:

```sh
docker compose up --detach --wait
```

## Development

Requires Node 24, pnpm and, for the full check, a running Docker. The full check and pushing also require [gitleaks](https://github.com/gitleaks/gitleaks).

```sh
pnpm install
pnpm dev          # start the app locally, needs Postgres (see below)
pnpm db:generate  # create a migration after a change to src/lib/server/db/schema.ts
pnpm check:quick  # format, translations, colours, lint, types, unit tests
pnpm check        # everything, including build, licenses, workflows, docs, database, browser and image tests
```

To run `pnpm check` in two worktrees at the same time, give one of them another port: `E2E_PORT=4273 pnpm check`.

The first `pnpm check` downloads a browser, two Postgres images and the base images of the Docker image.

The app needs a Postgres database, for example a temporary one:

```sh
docker run --rm -d --name vitein-db -p 127.0.0.1:5432:5432 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:19-alpine
mkdir -p .data
ORIGIN=http://localhost:5173 DATA_DIR="$PWD/.data" DATABASE_URL=postgres://postgres@localhost:5432/postgres pnpm dev
```

It creates the schema at the start. Pictures of invitations go to `.data`, which Git ignores. All settings are described in [docs/betrieb.md](docs/betrieb.md).

Working with Claude Code also requires `jq` for the hooks in `.claude/hooks/` and the Svelte plugin: `/plugin marketplace add sveltejs/ai-tools`, then install the plugin `svelte`.

`pnpm install` also sets up a Git hook that searches for secrets before every push. It copies `.githooks/pre-push` into the Git folder, so that a checked-out branch cannot run its own hooks. After a change to that file, or if `.git/hooks/pre-push` is missing, run `pnpm run prepare`.

`/dev/ui` shows all components and templates of the design system, with `pnpm dev` and in a local build. It is not part of the Docker image. All colours and sizes are in `src/lib/ui/tokens.css`.

All visible texts are in `messages/`, one file per language. `pnpm dev`, `pnpm build` and `pnpm check:quick` turn them into code.

## Contributing

Bug reports and ideas are welcome as issues. We cannot accept code from outside yet. This will change with the first public release. Please never put real guest data or secret links into an issue, and report security problems privately, see [SECURITY.md](SECURITY.md).

## Documentation

- Produkt: [docs/product.md](docs/product.md)
- Roadmap: [docs/roadmap.md](docs/roadmap.md)
- Arbeitsablauf: [docs/ablauf.md](docs/ablauf.md)
- Spezifikationen: [docs/specs/](docs/specs/0.0-etappe-0.md)
- Betrieb: [docs/betrieb.md](docs/betrieb.md)
- Entscheide: [docs/decisions/](docs/decisions/)
- Sicherheit: [docs/sicherheit/](docs/sicherheit/pruefprozess.md)

Planning documents are in German until the first public release.
