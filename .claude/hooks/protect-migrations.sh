#!/usr/bin/env bash
# Blocks edits to migration files that are already committed.
set -uo pipefail
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 2
command -v jq >/dev/null || { echo "jq is required for this hook." >&2; exit 2; }
file=$(jq -r '.tool_input.file_path // empty') || exit 2
case "$file" in
  "$PWD"/drizzle/*) rel="${file#"$PWD"/}" ;;
  drizzle/*) rel="$file" ;;
  *) exit 0 ;;
esac
if git cat-file -e "HEAD:$rel" 2>/dev/null; then
  echo "$rel is already committed. Create a new migration instead." >&2
  exit 2
fi
exit 0
