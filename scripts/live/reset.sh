#!/usr/bin/env bash
# Restores Inbox and Knowledge Base in the test vault from the seed copy.
set -euo pipefail

REPO_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)
VAULT_DIR=${VAULT_DIR:-$REPO_DIR/tmp/testvault}
SEED_DIR=${SEED_DIR:-$REPO_DIR/tmp/testvault-seed}
RESET_FOLDERS=("Inbox" "Knowledge Base")

. "$REPO_DIR/scripts/live/lib.sh"

require_inside_tmp "$VAULT_DIR" "$SEED_DIR"
for d in "${RESET_FOLDERS[@]}"; do
	[ -d "$SEED_DIR/$d" ] || die "seed folder missing: $SEED_DIR/$d (run setup.sh)"
done
for d in "${RESET_FOLDERS[@]}"; do
	rsync -a --delete "$SEED_DIR/$d/" "$VAULT_DIR/$d/"
done
echo "reset: ${RESET_FOLDERS[*]} in $VAULT_DIR"
