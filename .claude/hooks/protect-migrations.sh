#!/usr/bin/env bash
# Blocks edits to migration files that are already committed, in every worktree of the project.
set -uo pipefail
. "$(dirname "$0")/checkout.sh" || exit 2
command -v jq >/dev/null || { echo "jq is required for this hook." >&2; exit 2; }
input=$(cat)
file=$(jq -r '.tool_input.file_path // empty' <<<"$input") || exit 2
[ -n "$file" ] || exit 0
if [[ "$file" != /* ]]; then
  cwd=$(jq -r '.cwd // empty' <<<"$input") || exit 2
  file="${cwd:-${CLAUDE_PROJECT_DIR:-$PWD}}/$file"
fi
# In a folder that does not exist there is no file to protect.
folder=$(cd "$(dirname "$file")" 2>/dev/null && pwd -P) || exit 0
root=$(checkout_of "$folder") || exit 0
rel="${folder#"$root"}/$(basename "$file")"
rel="${rel#/}"
[[ "$rel" == drizzle/* ]] || exit 0
if git -C "$root" cat-file -e "HEAD:$rel" 2>/dev/null; then
  echo "$rel is already committed. Create a new migration instead." >&2
  exit 2
fi
exit 0
