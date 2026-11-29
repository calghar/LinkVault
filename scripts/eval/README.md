# Eval replay

Runs the real `processLink` over an in-memory vault, with stored model replies instead of a model. No network.

```
npm run eval -- [flags]
```

| Flag | Default |
| --- | --- |
| `--kb` | `scripts/eval/kb` (KB notes, filed under `Knowledge Base/`) |
| `--cases` | `scripts/eval/cases.jsonl` |
| `--model` | `granite4.1-3b` |
| `--replies` | `scripts/eval/replies/<model>/` |
| `--baseline` | `scripts/eval/baseline.json` |
| `--update-baseline` | off; writes the baseline instead of comparing |

Exit 0 only when every non-stale case outcome equals the baseline. Exit 1 on a difference or a missing baseline, 2 on an error.

## Live mode

Sends each case's real prompts through the plugin's provider classes (`requestUrl` is backed by `fetch`) and prints request latency.

```
npm run eval -- --live --provider <anthropic|ollama|openrouter> --model <m> [--runs n] [--record] [--ollama-host url]
```

- Keys come from `ANTHROPIC_API_KEY` or `OPENROUTER_API_KEY`. They are never printed or stored. Ollama needs none; the host defaults to `http://localhost:11434`.
- `--runs n` repeats the case set. p50/p95 cover every request of all runs; the printed cases, `--record` and the results file use the last run.
- `--record` writes `<replies>/<id>.json` for replay, where `<replies>` is `--replies` or `scripts/eval/replies/<model with ":" and "/" as "-">`. It does not touch the baseline.
- Each run writes `scripts/eval/results/<model slug>-<ISO date>.json`: `provider`, `model`, `runs`, `summary` (with `p50Ms`, `p95Ms`) and per case `outcome`, `status`, `latencyMs`.
- `--prompt-file <path>` replaces the file-match prompt (arms in `scripts/eval/prompts/`). `--guard none|unconfirmed|every` adds a YES/NO verification call before filing: `unconfirmed` for bare names and `NEW:` naming an existing note, `every` for every match. Both are live only.
- Live mode ignores the baseline and exits 0 unless the setup is invalid (2).
- `npm run eval -- --compare a.json b.json` lists the cases whose note or section differs, one per line with both outcomes. Exit 0 if none differ, 1 otherwise.
- `npm run eval -- --paired [label=]a1.json,a2.json [label=]b1.json,b2.json` prints one row per arm, or a paired misroute comparison of two arms with an exact sign test.

## Files

- `kb/`: synthetic knowledge base (11 topic notes and `Index.md`) with near-neighbour pairs. Invented topics, `example.test` URLs.
- `cases.jsonl`: one JSON object per line: `id`, `title`, `url`, `content`, `expectedNote` (`null` = should decline), optional `expectedSection`. Each case becomes one Inbox note.
- `replies/<model>/<id>.json`: `{"steps": [{"hash", "reply"}]}`, one entry per request in order. `hash` is the SHA-256 of the prompt sent. The shipped `replies/granite4.1-3b/` were recorded from `granite4.1:3b-q4_K_M` (Ollama, temperature 0, `num_ctx` 8192). A prompt change marks the affected cases stale until they are re-recorded.
- `baseline.json`: `{"<id>": {"note", "section"}}`, `null` when the link stayed in Inbox.
- `.out/` is the bundle, `results/` is for live runs. Both are gitignored.

## Outcomes and metrics

- `correct`: filed in `expectedNote`. `misrouted`: filed in another existing KB note. `declined`: left in Inbox or filed into a new note.
- A decline case that gets a new note counts as `declined`, which is right for it. A routable case that gets a new note also counts as `declined`, a miss.
- `correct section`: among correct cases with `expectedSection`.
- `malformed reply`: cases with a reply that is not JSON (extract, new note) or not `MATCH:`/`NEW:`/`NONE` (match steps).
- Prompt tokens are estimated as characters / 4.
- A case is stale when a sent prompt differs from its recorded hash, or has no recorded step. It is listed and left out of every total and of the baseline comparison.
