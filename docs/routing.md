# Routing

How LinkVault decides where a link goes.

## The pipeline

Running **"LinkVault: Process Link to KB"** on an inbox note makes up to four AI calls:

- **Extract** — pulls a title and one-sentence summary from the note
- **Match file** — picks a KB note, proposes a new one, or declines
- **Name new note** — only when nothing matched: names a note from the link's content
- **Match section** — picks an H2 section within the chosen note

Between matching and writing, the URL is checked against your whole KB. If it is already
filed, you're told where and nothing is written — so a duplicate never leaves a half-made
note behind.

## Choosing the note never guesses

If no existing note covers the link, LinkVault creates one rather than filing it somewhere
approximate. A link is left in your Inbox only when no usable name can be produced.

This is the behaviour that fixed misrouting. Previously an unmatched reply fell through to
the *first* file in the list, so a general-interest link could land in a security note with
no signal that anything had gone wrong.

## Choosing the section does fall back

If the note is clear but no section fits, the link goes into that note's first section and
you're told. A row in the wrong section is a two-second fix, unlike a link filed under the
wrong topic — so this is the one place the plugin still guesses, and it guesses only
*within* a note it chose confidently.

## The match contract

Match prompts ask the model to reply with exactly one line:

```
MATCH: <exact name from the list>
NEW: <short hyphenated topic name>     (file match only)
NONE
```

`NONE`, an unrecognised name, or an unparseable reply all mean "no existing note fits". For
the file match that starts the new-note flow; for the section match it falls back to the
note's first section.

If you've customised a prompt from an older release, a reply that *exactly* names a file or
section is still accepted — but a reply that merely contains a name is not, since that was
the guess behind misrouted links.

## New notes

A created note is named after the **subject area** the link belongs to, never the link
itself. The naming step is given your existing note names so it matches their level of
generality — a link about one company's valuation creates `Space-Industry`, not
`SpaceX-Valuation`, leaving a note that collects further links on that subject.

Names are normalised to `Title-Case-Hyphenated` and validated before anything is created:
non-empty, 60 characters or fewer, no path separators, and not leftover placeholder text. A
name matching an existing note reuses that note rather than creating a second one.

New notes follow the same structure as hand-written ones:

```markdown
# Space Industry

#space #aerospace #launch-vehicles

[[Index]] → Links on the commercial space industry, launch providers, and satellite operators.

---

## Launch Providers & Operators

| Title | Link | Key Points |
|------|------|------|
```

The section heading describes the kind of link it holds, matching how your existing notes
are organised, rather than a fixed "Overview". The backlink points at your configured index
note, and the table header is your configured header marker, so a customised marker still
produces a valid table.

### URL kinds

The file-match step sees each link's `kind` (for example `paper`). With **Detect URL kinds** on, or
the `small` profile, a YouTube, arXiv, GitHub or `.pdf` URL sets that kind to `video`, `paper`,
`repo` or `pdf` instead of the model's. See [Configuration](configuration.md#capture).

## Routing rules

The **Routing rules** setting (Capture) sends links from chosen sites to a note you name, with no
file-match or new-note call. It is empty by default, which changes nothing.

```
# one rule per line: pattern -> Note, or pattern -> Note > Section
github.com -> Tools-Resources
*.arxiv.org -> AI-Security > Notable Papers
example.com/blog -> Blogs
```

- The first matching line, in text order, wins.
- A pattern matches when the URL host equals the pattern host, ignoring case and a leading
  `www.`. `*.host` matches subdomains of `host`, not `host` itself. A path after the host must be
  a prefix of the URL path (case-sensitive).
- A pattern needs at least two host labels, so `*.com` is rejected. `#` starts a comment.
- **Note** is a note name in the KB, matched ignoring case. If it does not exist, the link stays
  in the Inbox and the notice says `rule target <name> not found`.
- **Section** is an H2 of that note, matched ignoring case. With a section, the section match is
  skipped. If the note has no such section, the section match runs as usual and the filing is
  flagged `rule section missing`.
- A line that does not parse is ignored, and the settings tab shows its line number.
- The extract call still runs, and the duplicate check runs for rule-routed links too.

## Confirm before filing

**Confirm before filing** (Capture settings) defaults to `Off`.

- **New notes** opens a dialog before a new note is created. Edit the name, or pick an existing
  note to file into. A typed name takes the same checks as a generated one, and a name that matches
  an existing note files into it. The section is then matched in the note you picked.
- **All** also shows the section, title and key points before any row is written. The section
  list is the chosen note's sections. A new note offers its own first section. Whitespace in the
  title and key points is collapsed, and the usual 60 and 80 character limits apply.

Cancel or close the dialog and the note stays in the Inbox with the reason `cancelled`; nothing
is created, written or trashed. The dialog is for **Process link to KB** only. A batch never asks:
a note that would need an answer stays in the Inbox as `needs confirmation`.

## Review note

**Review note** (Capture settings) is a path such as `Review.md`. It is empty by default, and
nothing is written then. A path inside the KB or Inbox folder is refused.

Each item below appends one line, in single-note and batch runs. The note is created if absent,
and existing lines are never changed.

- a file matched by a bare name instead of `MATCH:`
- a section fallback (`no clear section`)
- a rule section that does not exist (`rule section missing`)
- a note left in the Inbox, with the reason

```
- [ ] 2026-11-29 [[Tools-Resources#Talks & Videos]] "Cluster audit" <https://example.com/a> — bare-name match
- [ ] 2026-11-29 [[Inbox/05-thin-clip]] "Just a moment..." <https://example.com/b> — blocked page: just a moment
```

A clean filing and a duplicate write no line.

## Duplicate links

Before writing, LinkVault checks whether the URL is already filed anywhere in your KB — not
just in the matched note. One URL lives in one note, so filing the same link into a second
note has to be done by hand.

Comparison ignores scheme case, host case, and a trailing slash. Links differing by path
case, query string, or fragment are treated as distinct, which errs toward filing a new link
rather than silently dropping one.

## Processing the whole Inbox

The **Process all inbox notes** command files every Markdown note under the Inbox folder, one
at a time in path order, with no dialogs. Each note goes through the same steps as the
single-note command, and `afterProcessing` applies only to notes that were filed.

- A progress notice shows `LinkVault: n/N`.
- A note that needs confirmation stays in Inbox with the reason `needs confirmation`; file it
  with the single-note command.
- Running the command again during a run stops it after the current note.
- Three notes in a row that fail with an error stop the run and report the last error.
- **Process link to KB** refuses with a notice while a run is active.
- At the end a notice lists the filed, duplicate and left-in-Inbox counts, and each note left
  in Inbox with its reason and a link that opens it.

## Undoing a filing

The **Undo last filing** command reverts every link filed by the latest run since the plugin
loaded (a single-note run or a batch), newest first. The record is kept in memory only, so it
is gone after a restart and after one undo.

- A row is removed only when a line identical to it is still in the section it was filed
  under. A row you edited is left in place and listed in the result notice.
- A note the run created is moved to the trash when it still holds exactly what the run left,
  and the index is rebuilt. A created note you edited stays; only the row is removed.
- With **Create link notes** on, the link note the run created is also moved to the trash when
  its modification time is unchanged since creation. An edited link note stays, and the notice
  lists it under the left-unchanged notes.
- Inbox notes trashed by `afterProcessing` are not restored. The notice gives their number;
  they are in Obsidian's trash.
- With nothing recorded, or after the run was undone, the notice says `nothing to undo`.

## Prompt updates

If you never edited the prompts, they update automatically when the plugin updates — a
stored prompt identical to an older shipped default is replaced. Prompts you actually
customised are never overwritten.

This matters because saved settings take precedence over defaults: anyone who had changed
any setting held a frozen copy of the prompts from that release and would otherwise never
receive a revision.
