#!/usr/bin/env bash
# Builds the live-test profile, vault and seed under tmp/. Launches nothing.
set -euo pipefail

REPO_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)
PROFILE_DIR=${PROFILE_DIR:-$REPO_DIR/tmp/obsidian-data}
VAULT_DIR=${VAULT_DIR:-$REPO_DIR/tmp/testvault}
SEED_DIR=${SEED_DIR:-$REPO_DIR/tmp/testvault-seed}
FIXTURE_DIR=${FIXTURE_DIR:-$REPO_DIR/tests/fixtures/vault}
DATA_TEMPLATE=${DATA_TEMPLATE:-$REPO_DIR/scripts/live/data.template.json}
OWNER_JSON=${OWNER_JSON:-$HOME/Library/Application Support/obsidian/obsidian.json}
OBSIDIAN_BIN=${OBSIDIAN_BIN:-/Applications/Obsidian.app/Contents/MacOS/obsidian}
DEBUG_PORT=${DEBUG_PORT:-9222}
VAULT_ID=${VAULT_ID:-0123456789abcdef}
PLUGIN_ID=linkvault
PLUGIN_FILES="main.js manifest.json styles.css"

. "$REPO_DIR/scripts/live/lib.sh"

# Every check runs before the first write.
require_inside_tmp "$PROFILE_DIR" "$VAULT_DIR" "$SEED_DIR"
[ -d "$FIXTURE_DIR" ] || die "fixture vault not found: $FIXTURE_DIR"
[ -f "$DATA_TEMPLATE" ] || die "data template not found: $DATA_TEMPLATE"
PROFILE_DIR=$(resolve "$PROFILE_DIR")
VAULT_DIR=$(resolve "$VAULT_DIR")
SEED_DIR=$(resolve "$SEED_DIR")

owner_sha() { shasum -a 1 "$OWNER_JSON" 2>/dev/null | cut -d' ' -f1 || echo absent; }
echo "owner obsidian.json SHA-1 before: $(owner_sha)"

mkdir -p "$PROFILE_DIR" "$VAULT_DIR/.obsidian/plugins/$PLUGIN_ID" "$SEED_DIR"
printf '{"vaults":{"%s":{"path":"%s","ts":%s000,"open":true}}}\n' \
	"$VAULT_ID" "$VAULT_DIR" "$(date +%s)" >"$PROFILE_DIR/obsidian.json"

rsync -a "$FIXTURE_DIR/" "$VAULT_DIR/"
rsync -a "$FIXTURE_DIR/" "$SEED_DIR/"

PLUGIN_DIR=$VAULT_DIR/.obsidian/plugins/$PLUGIN_ID
printf '["%s"]\n' "$PLUGIN_ID" >"$VAULT_DIR/.obsidian/community-plugins.json"
for f in $PLUGIN_FILES; do ln -sfn "$REPO_DIR/$f" "$PLUGIN_DIR/$f"; done
[ -f "$REPO_DIR/main.js" ] || echo "warning: main.js missing, run 'npm run build'" >&2
[ -f "$PLUGIN_DIR/data.json" ] || cp "$DATA_TEMPLATE" "$PLUGIN_DIR/data.json"

echo "profile: $PROFILE_DIR"
echo "vault:   $VAULT_DIR"
echo "seed:    $SEED_DIR"
echo "launch (long-lived shell):"
printf '  %q --user-data-dir=%q --remote-debugging-port=%s &\n' "$OBSIDIAN_BIN" "$PROFILE_DIR" "$DEBUG_PORT"
echo "owner obsidian.json SHA-1 after setup: $(owner_sha)"
