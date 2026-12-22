#!/usr/bin/env bash
# Fork-only: take updates from jiangge/pi-cache-optimizer. See docs/fork.md.
#
#   scripts/sync-upstream.sh --check   report what upstream has that the fork lacks; changes nothing
#   scripts/sync-upstream.sh           merge upstream into a new branch and run the checks
#
# Never pushes and never touches master.
set -euo pipefail

UPSTREAM_URL="https://github.com/jiangge/pi-cache-optimizer.git"
# Upstream paths the fork deletes. An upstream edit to one is a modify/delete conflict: keep it deleted.
DROPPED=(.pi/extensions/trellis)

die() { echo "sync-upstream: $*" >&2; exit 1; }

case "${1:-}" in
  "" | --check) ;;
  *) die "usage: scripts/sync-upstream.sh [--check]" ;;
esac

cd "$(git rev-parse --show-toplevel)"
[ "$(git rev-parse --is-shallow-repository)" = false ] || die "shallow clone; run: git fetch --unshallow origin"

git remote get-url upstream >/dev/null 2>&1 || git remote add --no-tags upstream "$UPSTREAM_URL"
git fetch --quiet origin master
git fetch --quiet upstream master
fork="$(git rev-parse refs/remotes/origin/master)"
theirs="$(git rev-parse refs/remotes/upstream/master)"
version="$(git show "$theirs:package.json" | sed -n 's/^  "version": "\(.*\)",$/\1/p')"

echo "Fork layer (origin/master against the upstream commit it is based on):"
git diff --stat "$(git merge-base "$fork" "$theirs")" "$fork" | cat
echo

behind="$(git rev-list --count "$fork..$theirs")"
if [ "$behind" = 0 ]; then
  echo "Up to date with upstream $version."
  exit 0
fi
echo "Behind upstream $version by $behind commits:"
git log --no-merges --format='  %h %s' "$fork..$theirs" | cat

if [ "${1:-}" = --check ]; then
  echo
  if files="$(git merge-tree --write-tree --name-only --no-messages "$fork" "$theirs")"; then
    echo "Merges cleanly."
  else
    echo "Conflicts to resolve:"
    tail -n +2 <<<"$files" | sed 's/^/  /'
  fi
  exit 0
fi

[ -z "$(git status --porcelain)" ] || die "working tree is not clean"
branch="chore/sync-upstream-$version"
git switch --quiet --no-track -c "$branch" "$fork"
echo
echo "Merging into $branch"
git merge --no-ff --no-commit "$theirs" || true
git rm -rq --ignore-unmatch -- "${DROPPED[@]}"
if [ -n "$(git diff --name-only --diff-filter=U)" ]; then
  echo
  echo "Resolve these, keeping upstream's code and re-adding the fork's lines (docs/fork.md):"
  git diff --name-only --diff-filter=U | sed 's/^/  /'
  echo "Then: git add <files> && git commit, then npm ci && npm run check"
  exit 1
fi
git commit --quiet -m "chore: sync upstream $version"

npm ci
npm run check
git diff --check "$theirs" HEAD
echo
echo "Ready. Fork layer on upstream $version:"
git diff --stat "$theirs" HEAD | cat
echo
echo "Next: git push -u origin $branch, open a pull request on the fork, and land it with \"Create a merge commit\" (never squash or rebase)."
