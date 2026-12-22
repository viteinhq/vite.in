# vite.in

Invitations without accounts. Self-hostable, no tracking, guest data deletes itself.

**Status:** under development, not ready for use.

## Development

Requires Node 24, pnpm and, for the full check, a running Docker. Pushing requires [gitleaks](https://github.com/gitleaks/gitleaks).

```sh
pnpm install
pnpm dev          # start the app locally
pnpm check:quick  # format, lint, types, unit tests
pnpm check        # everything, including build, licenses, workflows, docs, database and browser tests
```

The first `pnpm check` downloads a browser and a Postgres image.

`pnpm install` also sets up a Git hook that searches for secrets before every push. If `git config core.hooksPath` does not print `.githooks`, run `pnpm run prepare`.

## Documentation

- Produkt: [docs/product.md](docs/product.md)
- Arbeitsablauf: [docs/ablauf.md](docs/ablauf.md)
- Spezifikationen: [docs/specs/](docs/specs/0.0-etappe-0.md)
- Entscheide: [docs/decisions/](docs/decisions/)
- Sicherheit: [docs/sicherheit/](docs/sicherheit/pruefprozess.md)

Planning documents are in German until the first public release.
