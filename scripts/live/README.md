# Live harness

Runs the built plugin in a real Obsidian against a synthetic vault and a local Ollama. It uses its own Obsidian profile under `tmp/`, so the owner's vaults and `obsidian.json` are never opened.

Requires macOS, Node 22+, `rsync`, `/Applications/Obsidian.app`, and Ollama with the model named in `data.template.json`. Paths below are relative to the repo root.

## Files

| File | Purpose |
| --- | --- |
| `setup.sh` | Builds `tmp/obsidian-data`, `tmp/testvault` and `tmp/testvault-seed`. Launches nothing. |
| `drive.mjs` | Enables the plugin over CDP, opens a note, runs `linkvault:process-link-to-kb`, prints notices and KB rows. |
| `reset.sh` | Restores `Inbox` and `Knowledge Base` from the seed. |
| `data.template.json` | Plugin settings copied into the vault on first setup: Ollama, no secrets, `afterProcessing: keep`. |
| `lib.sh` | Path guard shared by the shell scripts. |

## Run

```sh
npm run build
scripts/live/setup.sh        # prints the launch command and the owner obsidian.json SHA-1
```

Run the printed launch command from a long-lived shell, then wait about 10 seconds:

```sh
/Applications/Obsidian.app/Contents/MacOS/obsidian \
  --user-data-dir="$PWD/tmp/obsidian-data" --remote-debugging-port=9222 &
node scripts/live/drive.mjs Inbox/02-github-repo.md 200
```

`drive.mjs` exits 0 once a result notice appears, 1 on timeout, 2 when the open vault is outside `tmp/`. It prints the owner `obsidian.json` SHA-1 at start and end. Both must equal the value `setup.sh` printed.

## Assert

- The last notice reads `"<title>" -> <KB note> > <section>`.
- `hits` holds one KB file with one row containing the fixture URL.
- Row cells contain no unescaped `|`.
- For `05-thin-clip`, no row holds `https://example.com/protected-page`, or the row has the fallback title.
- A second run of the same fixture says `already filed ... nothing written`.

## Reset and stop

```sh
scripts/live/reset.sh
pkill -f -- "--user-data-dir=$PWD/tmp/obsidian-data"
```

After a rebuild, run `app.plugins.disablePlugin('linkvault')` then `enablePlugin('linkvault')` in the test window, or restart the instance.

## Path variables

Each script sets its paths at the top. Environment overrides: `PROFILE_DIR`, `VAULT_DIR`, `SEED_DIR`, `FIXTURE_DIR`, `OWNER_JSON`, `OBSIDIAN_BIN`, `DEBUG_PORT`, `CDP_PORT`.

`setup.sh` and `reset.sh` exit non-zero, before writing anything, when `PROFILE_DIR`, `VAULT_DIR` or `SEED_DIR` resolves outside this repo's `tmp/`.

```sh
PROFILE_DIR=/tmp/x scripts/live/setup.sh   # refused, exit 1
```

## Limits

- The test window appears on screen.
- `setup.sh` does not copy the app package. Obsidian runs its installed version.
- Re-running `setup.sh` restores fixtures over the vault and keeps an existing `data.json`.
