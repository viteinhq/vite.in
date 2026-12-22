# Changelog

## Unreleased

- Project setup: specifications, decisions and security process.
- App skeleton with SvelteKit 3 and the commands `pnpm check:quick` and `pnpm check`, which also run on every pull request.
- Security checks on every pull request and weekly: secrets, vulnerable dependencies, static analysis and, once there is one, the Docker image.
- A Git hook searches for secrets before every push. It needs gitleaks.
- New dependency versions are installed only after seven days.
- `pnpm check` verifies that workflows follow the security rules and that the documentation matches the code.
