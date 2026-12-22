#!/usr/bin/env bash
# Formats the file that was just changed. Does nothing until Prettier is installed.
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
[ -x node_modules/.bin/prettier ] || exit 0
file=$(jq -r '.tool_input.file_path // empty')
[ -n "$file" ] && node_modules/.bin/prettier --write --ignore-unknown "$file" >/dev/null
exit 0
