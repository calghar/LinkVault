# Changelog

All notable changes to LinkVault will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/), and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Planned

- **Growth** — mobile support (flip `isDesktopOnly`) and a `normalizePath()` pass for clean re-submission.

## [1.7.0] - 2026-12-06

### Added

- Added the **Keep digest story** command (`keep-digest-story`): pick a story in a generated digest note, and it is written to the Inbox with Web Clipper properties and filed into the KB
- Added the `digestFolder` setting, default `Digest`, naming the folder whose notes **Keep digest story** reads

## [1.6.3] - 2026-11-29

### Added

- Added `npm run lint:scanner`, which runs the Obsidian community scanner's configuration with no warnings allowed, and `npm run lint:fix`, which applies the automatic fixes; the pre-commit hook points at `lint:fix` when lint fails

### Changed

- Changed `eslint-plugin-obsidianmd` to `0.6.0`, and `npm run lint` now runs the scanner pass after the repository rules
- Moved the `eval/` harness to `scripts/eval/`, so `npm run eval` and the paths in the docs use `scripts/eval/`

### Fixed

- Fixed the scanner's `prefer-create-el` warnings in `src/batch.ts`: the batch summary now uses `createDiv`
- Fixed the scanner's unsafe-value, `fetch`, `global` and console warnings in the eval harness: the harness is no longer scanned as plugin code

## [1.6.2] - 2026-11-29

### Added

- Added `npm run hooks:install`, which installs a pre-commit hook that runs `npm run lint` and the type check

### Changed

- Changed the minimum Obsidian version to `1.13.0`; the settings tab now uses only `getSettingDefinitions()` and no longer provides the deprecated `display()`
- Changed the `process-inbox` command name to **Process all inbox notes**
- Changed `npm run lint` to run the typed `typescript-eslint` rules and `no-console` on `src/`, `tests/` and `eval/`
- Changed console output to go through `src/log.ts`, with debug output still gated by `debugMode`

### Fixed

- Fixed the `obsidianmd/ui/sentence-case` disable and undescribed lint directives flagged by the plugin review: the command name now passes the rule and no disable remains in `src/`
- Fixed `globalThis` use in `eval/run.ts` and unsafe typed values in `src/llm.ts` and `src/row-template.ts`

## [1.6.1] - 2026-11-29

### Fixed

- Fixed settings missing from Obsidian's settings search on 1.13 and later: the settings tab now provides `getSettingDefinitions()` and keeps `display()` only for older versions
- Fixed retry and request-timeout timers using `activeWindow.setTimeout`: they now use `window.setTimeout` and `window.clearTimeout`

## [1.6.0] - 2026-11-29

### Added

- Added the `openai-compatible` provider class for any server with `/chat/completions`, using `openaiCompatBaseUrl` and an optional key in the `linkvault-openai-compat-key` secret; the settings tab does not list it yet
- Added `OpenAI-compatible (local server)` to the Provider dropdown with Server preset (LM Studio, llama.cpp, vLLM, Ollama `/v1`, MLX, custom), Base URL and an optional API key; switching provider now also resets `routingModel` and keeps the OpenAI-compatible URL and preset. New settings `openaiCompatPreset` and `routingModel` default to `lmstudio` and empty
- Added `response_format` JSON-schema output on `openai-compatible` extract and new note requests when `modelProfile` is `small`; the `mlx` preset never sends it, and a 4xx reply other than 429 is resent once without it
- Added a `/models` check to **Test connection** for `openai-compatible`: it names a missing model with up to 10 listed ids, accepts an empty model when the server lists exactly one, and falls back to a chat call on a 404
- Added a **Routing model** setting: when set, the file and section match calls use it and extraction and new note naming keep the main model; **Test connection** tests it and labels its failure
- Added a mobile hint under **Provider** when the Ollama host or OpenAI-compatible Base URL is `localhost` or `127.0.0.1` on a phone or tablet
- Added the `requestTimeoutSeconds` setting (`0` by default): a request with no reply in that time fails with `network_error` and is not retried; `0` adds no timer

### Changed

- Changed the plugin description in `manifest.json` to list OpenAI-compatible servers

### Fixed

- Fixed **Undo last filing** leaving the link note it created, which made the same link report as already filed; an unedited link note now moves to trash

## [1.5.0] - 2026-11-29

### Added

- Added the `createLinkNotes` toggle (off) and `linkNotesFolder` (`Links`) settings. The folder must lie outside the KB and inbox folders, and its files are excluded from routing and duplicate scans while link notes are on
- Added link notes: with `createLinkNotes` on, each filed link also gets a note in the link notes folder with `url`, `title`, `summary`, `why`, `kind`, `field`, `tags`, `status`, `date_saved` and `kb_note` properties, written after the row. A failure keeps the row and the Inbox note. See `docs/link-notes.md`
- Added `LinkVault.base` in the link notes folder: a Bases file with the views "All links", "Unread over 7 days" and "By KB note". It is created once, never overwritten, and created again after a delete
- Added the commands "Open random unread link" (`open-random-unread-link`) and "Mark link as read" (`mark-link-read`) for link notes
- Added the `linkNoteTags` setting (`off` by default). `inherit` writes the KB note's tags, limited to tags already used in the vault, to the link note's `tags` property
- Added the `llm` link note tag mode and the `tagPrompt` setting: one extra model call picks up to three tags from the 50 most used vault tags; picks outside the list are dropped
- Added a duplicate check by link note `url` while `createLinkNotes` is on; the notice names the note's `kb_note` and nothing is written
- Added a link note `summary` from one extra model call, capped at 500 characters, with the new `linkNoteSummaryPrompt` setting; blank or missing Inbox `why` is left out, and a failed call falls back to the key points
- Added the `rowTemplate` setting (empty) to shape the KB table row with `{{title}}`, `{{url}}`, `{{keypoints}}`, `{{date}}`, `{{kind}}`, `{{field}}`, `{{tags}}` and `{{note}}`. Empty keeps the 1.2.x row
- Added the `relatedLinks` setting (off by default): a new link note gets a marked region listing up to five other link notes that share a tag or its `kb_note`. Only link notes are written
- Added the command "Build link digest" (`build-link-digest`): writes the link notes saved in the last 7 days, grouped by `kb_note`, into `LinkVault Digest.md` between markers; text outside the markers is kept and malformed markers write nothing

## [1.4.0] - 2026-11-29

### Added

- Added a **Detect URL kinds** setting (off by default) that labels YouTube, arXiv, GitHub and `.pdf` links as `video`, `paper`, `repo` and `pdf` whatever the model replied; the `small` profile also labels `.pdf` links
- Added the **Use clipper properties** setting (off by default): a Web Clipper `description` of 20+ characters is filed as the key points with no extract call; otherwise `site`, `author`, `published`, `description`, `tags` and `highlights` lead the content sent to the AI
- Added the **Detect bad pages** setting (off by default): a clip under 25 words, or under 150 words with a block-page phrase such as `just a moment`, is left in the Inbox with no AI call and the reason `empty page` or `blocked page: <phrase>` in the notice
- Added the **Process all Inbox notes** command (`process-inbox`), which files every Inbox note in path order, stops when run again or after three errors in a row, and lists the notes it left
- Added the **Undo last filing** command (`undo-last-filing`), which reverts the latest single or batch run newest first and reports rows you edited
- Added the **Routing rules** setting (empty by default): `pattern -> Note` or `pattern -> Note > Section` lines send matching links to that note with no file-match or new-note call; bad lines are listed by number in the settings tab
- Added the **Confirm before filing** setting (`Off` by default): `New notes` asks before a new note is created, and `All` also lets you change the section, title and key points before anything is written; cancel leaves the note in the Inbox, and a batch defers such notes as `needs confirmation`
- Added an optional review note that records bare-name matches, section fallbacks and links left in Inbox

### Internal

- Split `processLink` into `processInboxNote`, which returns a typed outcome, and a wrapper that shows the unchanged notices
- Added `src/rules.ts`, a parser and matcher for routing rules

## [1.3.0] - 2026-11-29

### Added

- Added the `modelProfile` setting (`standard` or `small`, `standard` by default) that switches on the options below for local models of 1B to 8B parameters; prompts are unchanged
- Added an Ollama **Keep alive** setting that sets `keep_alive` on requests; empty sends nothing
- Added word-boundary cuts for the table title and key points while `modelProfile` is `small`; `standard` rows are unchanged
- Added JSON-schema `format` on Ollama extract and new note requests when `modelProfile` is `small`; a 4xx reply other than 429 is resent once without it
- Added URL-kind labels for arXiv, GitHub and YouTube while `modelProfile` is `small`
- Added capability hints to the Ollama **Test connection** notice: model not installed, context window above the model limit, and a small model that suggests the `small` profile; no setting is changed

## [1.2.1] - 2026-11-29

### Changed

- Changed KB rows and the index to be written atomically; edits made during processing are kept

### Fixed

- Fixed unexpected command errors going unreported; they now show a `LinkVault: <message>` notice and are logged

### Internal

- Added a CI workflow running lint, tests and build, and extended `npm run lint` to cover `tests/`
- Added `newNotePrompt` to the prompt migration, with an empty superseded list
- Documented the live test harness in `docs/development.md` and `scripts/live/README.md`
- Refactored provider HTTP handling in `src/llm.ts` to share one request helper, with unchanged requests
- Added an offline eval replay runner (`npm run eval`) that files cases from stored model replies and compares outcomes with a baseline
- Added 19 synthetic eval cases, an 11-note synthetic KB, stored Granite replies, a baseline and an `Eval replay` CI step
- Added eval live mode (`--live`, `--runs`, `--record`, `--compare`) that sends the cases through the plugin's providers and reports p50 and p95 latency
- Documented `npm run eval` and how to re-record its replies in `docs/development.md`

## [1.2.0] - 2026-08-08

### Changed

- **The model is now shown what each note collects.** The file-match prompt listed bare filenames, so when two names were plausible for a link the model had nothing to separate them by and picked wrong — consistently, not randomly. Each candidate now carries the description after its `[[Index]] →` backlink and its section headings. A note with neither is still listed and still matchable on its name alone. Replies are resolved against note *names* only, exactly as before.
- **Ollama requests carry explicit generation options.** `temperature: 0` (the model's own default is 0.7, tuned for open-ended writing rather than picking one item from a list), the configured context window, and your **max tokens** setting. Routing is now reproducible run to run.
- **New "Context window" setting** for Ollama (default 8192, range 1024–131072). Ollama's own default is 4096 whatever the model's real window, which silently truncates the tail of the candidate list as a knowledge base grows. LinkVault now warns when any prompt it sends would exceed the configured window, rather than letting the truncation pass unseen.
- **Extraction also reports what kind of thing a link is** — paper, tool, repo, blog post, course — and the field it belongs to, and both match steps see them. Sections are usually named by artefact kind ("Key Blogs", "Notable Papers", "Tools & Monitoring"), so the section step was previously choosing on an axis it had never been shown.

Against a 16-note knowledge base with `qwen3:4b-instruct` via Ollama, over 18 cases built from real filed links — 15 with a known correct note, 3 that should be declined:

| | correct | misrouted | declined | correct section |
| --- | --- | --- | --- | --- |
| 1.1.0 | 7/15 | 6 | 3/3 | 9/15 |
| 1.2.0 | 12/15 | 2 | 3/3 | 11/15 |

Misrouting is the failure that matters: a declined link creates a new note you can see and merge, while a misrouted one is buried in the wrong place silently.

Not comparable with the "13–14/15" quoted for 1.1.0 — that knowledge base had 13 notes rather than 16, and its case set was not recorded.

**Descriptions do more of this work than the code does.** Of the improvement above, rewriting the sixteen note descriptions to state what each note collects *and where its boundary lies* ("scanning tools go to `[[Static-Analysis-Fuzzing]]`") accounted for the larger share. A note whose description is vague or absent still routes on its name alone. See [KB structure](docs/kb-structure.md).

### Fixed

- **Your max-tokens setting never reached Ollama.** It was sent only by the Anthropic and OpenRouter providers, so local runs used the server default regardless of what you configured.
- A note with a single section is filed into it without asking the model, which makes that note a silent catch-all. The bypass is now recorded in debug output.

### Internal

- A longer summary and an article excerpt for the matcher were built, measured and removed: 6/15 on their own against a 7/15 baseline, and no gain at all alongside the richer file list. More prose describes the same axis the summary already covered.

## [1.1.0] - 2026-07-19

### Added

- **Auto-update KB index** — an auto-generated listing of your KB files (note, H2 sections, and link count) is maintained inside a marker-delimited managed region of the index note. Content outside the markers is never touched. Refreshes automatically when processing a link creates a new KB file, and on demand via the new **"Rebuild KB index"** command.
- **Index file** setting — names the note whose managed region is maintained (default `Index`); that note is now excluded from AI matching so links are never routed into it.
- **Duplicate-link detection** — before writing, LinkVault checks whether the URL is already filed anywhere in your KB, not just in the matched note. A duplicate is reported with the note that already holds it, and nothing is written.

### Changed

- **BREAKING:** the provider API key is now stored in Obsidian's SecretStorage (added in Obsidian 1.11.4) instead of plaintext `data.json`. `minAppVersion` is raised to `1.11.4`; users on older Obsidian versions stay on 1.0.1 via `versions.json`.
- **Match prompts rewritten.** The model now replies `MATCH: <name>`, `NEW: <name>`, or `NONE`, and is told explicitly that a link touching a topic in passing is not a match. Measured on a 13-note KB with a local `qwen3:4b-instruct`, correct routing over a 15-case set rose from 11/15 to 13–14/15, with all three "no good match" cases correctly declined in every run.
- **A new note is created when nothing matches.** When no existing note covers a link, LinkVault names one from the link's content and files it there. A link is only left in the Inbox if no usable name can be produced. Previously an unmatched response fell through to the *first* file in the list, so links were silently misrouted.
- **New notes are named after a subject area, not the link.** The naming step is shown your existing notes so it matches their level of generality — a link about one company's valuation creates `Space-Industry`, not `SpaceX-Valuation`, so the note can collect further links on that subject.
- **New notes follow the structure of your existing ones**: title, tag line, a `[[Index]] →` backlink describing what the note collects, and a first section with an empty link table. The section heading describes the kind of link it holds — "Valuation Case Studies", "Attack Research" — rather than a fixed "Overview". The table header comes from your configured header marker rather than a fixed one.
- **New note names follow your KB's convention.** Generated names are normalised to `Title-Case-Hyphenated`, matching notes like `AI-Security`; existing acronyms are preserved rather than lowercased.
- **A wrong section no longer blocks filing.** If the note is clear but the section isn't, the link goes into that note's first section and you're told. Choosing the *note* still never guesses.
- Duplicate detection now runs before a note is created, so a link you've already filed can't leave an empty note behind.
- Customised prompts written before this release keep working: a reply that exactly names a file or section is still accepted. Replies that merely *contain* a name are not — that was the guess behind the misrouting.
- **Prompts you never edited now update with the plugin.** Saved settings take precedence over defaults, so anyone who had changed any setting held a frozen copy of the old prompts and would never have received this rewrite. A stored prompt identical to a previously shipped default is replaced on load; a prompt you actually edited is left exactly as you wrote it.

### Fixed

- **Rows now join a table Obsidian has reformatted.** Table headers are matched by their cell text rather than byte-for-byte, so the padding Obsidian's formatter adds to align columns no longer hides the table. Previously a reformatted note grew a second table beside the first, and the original became permanently unreachable.
- **A row can no longer land in a section nobody chose.** The search for a section's table ran to the end of the file, so a section with no table of its own borrowed the next section's. It is now bounded to the section.
- **Custom table headers get a valid separator.** New tables used a hardcoded three-column separator, so a header marker with a different column count produced a table Obsidian would not render.
- **Junk KB notes are no longer created from prompt text.** The old prompt ended with a literal example, `NEW: Descriptive-Theme-Name`, and small local models copied it verbatim — producing a note actually named `Descriptive-Theme-Name.md`. Proposed names are now validated (non-empty, length-limited, no path separators, not placeholder text) and an existing note of that name is reused rather than duplicated.

### Security

- API keys are no longer written to `data.json`, so they are never synced with vault files. An existing plaintext key is migrated into the secret store automatically on first launch (write-before-scrub, so a failed migration never loses the key). Rotate any key that was previously synced in plaintext.

### Documentation

- README trimmed to an overview and split into `docs/` — routing, KB structure, Web Clipper setup, configuration, and troubleshooting each have their own page. The minimum Obsidian version badge said 1.4.0; the plugin has required 1.11.4 since the secret store landed.

### Internal

- Build toolchain moved to `esbuild` 0.28 and the release workflow to Node 22, so the release build installs from the lockfile cleanly.
- Unit tests under `tests/`, run with `npm test`. They cover the pure functions — reply parsing, name validation, table and note construction, URL normalisation, and the managed index region — and were checked by reintroducing three past bugs to confirm each is caught. `@types/node` moved from the template's `^16` pin to `^22`, matching the Node version Obsidian actually ships.

## [1.0.1] - 2026-05-16

### Changed

- `minAppVersion` raised to 1.6.6, matching the Obsidian APIs the plugin actually calls.
- Provider responses are parsed through explicit types rather than `any`, so a malformed reply from Claude, Ollama, or OpenRouter is reported as an error instead of propagating `undefined` into the vault.
- Retry backoff uses `activeWindow.setTimeout`, so timers belong to the window the plugin is running in.

### Internal

- Release artifacts carry build provenance attestations. The `builtin-modules` dependency was dropped in favour of Node's own `module.builtinModules`.

## [1.0.0] - 2026-03-20

### Added

- Core "Process Link to KB" command: extract metadata, match file, match section, insert table row
- LLM provider support: Anthropic (Claude), Ollama (local), and OpenRouter
- Provider interface using the Strategy pattern
- Custom `LLMError` classes with automatic retry and exponential backoff for transient failures (rate limits, 5xx)
- Test Connection button in settings
- Custom base URL support for all providers
- Customisable prompts with template variables
- Three-tier fuzzy matching for file and section names (exact, case-insensitive, fallback)
- Automatic new KB file creation when LLM responds with `NEW: Theme-Name`
- Debug mode with detailed console logging
- Configurable inbox folder, KB folder, index exclusions, and post-processing behaviour
- GitHub Actions workflow for automated releases
