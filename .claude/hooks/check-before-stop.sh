#!/usr/bin/env bash
# Runs the quick check before a task may end, in the checkout where the work happened.
. "$(dirname "$0")/checkout.sh"
cwd=$(jq -r '.cwd // empty')
root=$(checkout_of "${cwd:-${CLAUDE_PROJECT_DIR:-.}}") || root="${CLAUDE_PROJECT_DIR:-.}"
cd "$root" || exit 2
echo "Quick check in $root" >&2
if [ ! -d node_modules ]; then
  echo "The dependencies are missing. Run: pnpm install --frozen-lockfile" >&2
  exit 2
fi
pnpm check:quick 1>&2 || exit 2
