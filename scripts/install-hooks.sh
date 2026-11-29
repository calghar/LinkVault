#!/bin/sh
# Install scripts/pre-commit.sh as the pre-commit hook in the shared git hooks dir.
set -eu

top=$(git rev-parse --show-toplevel)
hooks="$(git rev-parse --path-format=absolute --git-common-dir)/hooks"
target="$top/scripts/pre-commit.sh"
link="$hooks/pre-commit"

mkdir -p "$hooks"
if [ -e "$link" ] && [ ! -L "$link" ]; then
	echo "install-hooks: $link exists and is not a symlink; not overwriting." >&2
	echo "Move it aside or call $target from it, then run this again." >&2
	exit 1
fi
ln -sfn "$target" "$link"
echo "install-hooks: $link -> $target"
