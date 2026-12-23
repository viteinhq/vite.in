#!/usr/bin/env bash
# Formats the file that was just changed. Does nothing where Prettier is not installed.
. "$(dirname "$0")/checkout.sh"
file=$(jq -r '.tool_input.file_path // empty')
[ -n "$file" ] || exit 0
root=$(checkout_of "$file") || exit 0
# From the root of the checkout, so that .prettierignore does not see .claude/worktrees/.
cd "$root" || exit 0
[ -x node_modules/.bin/prettier ] || exit 0
node_modules/.bin/prettier --write --ignore-unknown "$file" >/dev/null
exit 0
