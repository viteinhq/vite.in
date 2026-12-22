#!/usr/bin/env bash
# Runs the quick check before a task may end. Does nothing until spec 0.1 defines it.
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
[ -f package.json ] || exit 0
jq -e '.scripts["check:quick"]' package.json >/dev/null 2>&1 || exit 0
pnpm check:quick 1>&2 || exit 2
