# Eval replay

Runs the real `processLink` over an in-memory vault, with stored model replies instead of a model. No network.

```
npm run eval -- [flags]
```

| Flag | Default |
| --- | --- |
| `--kb` | `eval/kb` (KB notes, filed under `Knowledge Base/`) |
| `--cases` | `eval/cases.jsonl` |
| `--model` | `granite4.1-3b` |
| `--replies` | `eval/replies/<model>/` |
| `--baseline` | `eval/baseline.json` |
| `--update-baseline` | off; writes the baseline instead of comparing |

Exit 0 only when every non-stale case outcome equals the baseline. Exit 1 on a difference or a missing baseline, 2 on an error.

## Files

- `cases.jsonl`: one JSON object per line: `id`, `title`, `url`, `content`, `expectedNote` (`null` = should decline), optional `expectedSection`. Each case becomes one Inbox note.
- `replies/<model>/<id>.json`: `{"steps": [{"hash", "reply"}]}`, one entry per request in order. `hash` is the SHA-256 of the prompt sent.
- `baseline.json`: `{"<id>": {"note", "section"}}`, `null` when the link stayed in Inbox.
- `.out/` is the bundle, `results/` is for live runs. Both are gitignored.

## Outcomes and metrics

- `correct`: filed in `expectedNote`. `misrouted`: filed in any other note. `declined`: left in Inbox.
- `correct section`: among correct cases with `expectedSection`.
- `malformed reply`: cases with a reply that is not JSON (extract, new note) or not `MATCH:`/`NEW:`/`NONE` (match steps).
- Prompt tokens are estimated as characters / 4.
- A case is stale when a sent prompt differs from its recorded hash, or has no recorded step. It is listed and left out of every total and of the baseline comparison.
