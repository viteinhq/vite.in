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
[ -L "$file" ] && file=$(realpath "$file")

# The migration and its folder may be deleted, but still committed. So start at what exists.
folder=$(dirname "$file")
rest=$(basename "$file")
while [ ! -d "$folder" ]; do
  rest="$(basename "$folder")/$rest"
  folder=$(dirname "$folder")
done
case "/$rest" in
  */../*) echo "Write the path without '..'." >&2; exit 2 ;;
esac
root=$(checkout_of "$folder") || exit 0
rel="$(git -C "$folder" rev-parse --show-prefix)$rest" || exit 2

# macOS does not distinguish upper and lower case in file names, so neither does this check.
committed=$(git -C "$root" ls-tree -r --name-only --full-tree HEAD) || exit 0
if grep -i '^drizzle/' <<<"$committed" | grep -qixF -- "$rel"; then
  echo "$rel is already committed. Create a new migration instead." >&2
  exit 2
fi
exit 0
