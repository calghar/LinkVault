# Development

Setup and project layout are in [CONTRIBUTING.md](../CONTRIBUTING.md).

## Commands

| Command | Does |
| --- | --- |
| `npm test` | Runs the Vitest unit tests once. |
| `npm run lint` | Runs ESLint over `src/`, `tests/` and `scripts/eval/`, then the community-scanner-equivalent config (`eslint.scanner.config.mjs`, `npm run lint:scanner`) with no warnings allowed. |
| `npm run lint:fix` | Same two runs with `--fix`. Suggestion-only findings stay manual. |
| `npm run build` | Type-checks, then writes the production `main.js`. |
| `npm run eval` | Replays stored model replies through `processLink` and compares outcomes with `scripts/eval/baseline.json`. No network. |
| `npm run dev` | Watch build. |

Run all three of `npm test`, `npm run lint` and `npm run build` before a PR. Each must exit 0. CI also runs `npm run eval`.

## Eval

`npm run eval` exits 0 only when every non-stale case outcome equals the baseline. A prompt change marks the affected cases stale until they are re-recorded.

Re-record the shipped replies against a local model, then refresh the baseline:

```sh
npm run eval -- --live --provider ollama --model granite4.1:3b-q4_K_M --record --replies scripts/eval/replies/granite4.1-3b
npm run eval -- --update-baseline
```

Flags, the live-mode results file, `--runs` and `--compare` are in [scripts/eval/README.md](../scripts/eval/README.md).

## Live harness

`scripts/live/` runs the built plugin in a real Obsidian against a synthetic vault (`tests/fixtures/vault`) and a local Ollama.

```sh
npm run build
scripts/live/setup.sh
# run the launch command it prints, then:
node scripts/live/drive.mjs Inbox/02-github-repo.md 200
scripts/live/reset.sh
```

Steps, assertions and variables are in [scripts/live/README.md](../scripts/live/README.md).

### Safety rules

- Launch Obsidian only with `--user-data-dir=<repo>/tmp/obsidian-data`.
- Never run the bare `obsidian` binary, even for `--version`. Without `--user-data-dir` it opens the owner's profile and vaults.
- Never point the harness at an owner vault. `setup.sh` and `reset.sh` refuse any path outside this repo's `tmp/`. `drive.mjs` refuses to run when the open vault is outside `tmp/`.
- Compare the owner `obsidian.json` SHA-1 printed by `setup.sh` with the one printed by `drive.mjs`. They must be equal.
- Commit only fixtures and `data.template.json`. Never commit a note name, note text or `data.json` value from a real vault.
