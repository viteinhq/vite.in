# Shared by the hooks. A subagent works in its own worktree, but CLAUDE_PROJECT_DIR always names
# the main checkout. So the hooks derive the checkout from the changed file or from `cwd`.

# Prints the root of the checkout that contains the given path, which does not have to exist yet.
# Fails outside this project, because the hooks must not run code from foreign folders.
checkout_of() {
  local dir="$1" root
  while [ ! -d "$dir" ]; do dir=$(dirname "$dir"); done
  root=$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null) || return 1
  [ "$(git_folder "$root")" = "$(git_folder "${CLAUDE_PROJECT_DIR:-.}")" ] || return 1
  printf '%s\n' "$root"
}

# All worktrees of a repository share this folder.
git_folder() {
  git -C "$1" rev-parse --path-format=absolute --git-common-dir
}
