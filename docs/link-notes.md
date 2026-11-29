# Link notes

With **Create link notes** on, each filed link also gets its own note in the **Link notes folder**
(default `Links`). Both settings sit in the "Link notes" block at the end of the settings tab.
The setting is off by default, and with it off LinkVault writes exactly what it wrote before.

The note is written after the KB row. A failed link note never undoes the row: you get a notice,
and the Inbox note is kept even when **After processing** is "Move to trash".

## Properties

| Property | Value |
| --- | --- |
| `url` | The Inbox `url` |
| `title` | The extracted title |
| `summary` | Model text of at most 500 characters from one extra call per link; the row's key points if that call fails or returns no usable JSON |
| `why` | The Inbox `why` property, verbatim; left out when the Inbox note has none or it is blank |
| `kind` | The extracted kind, such as `repo` |
| `field` | The extracted domain |
| `tags` | Always `[]` for now |
| `status` | `unread` |
| `date_saved` | Local date, `YYYY-MM-DD` |
| `kb_note` | A quoted wikilink to the KB note, for example `"[[Cloud-Security]]"` |

The body holds the summary and a `[Source](url)` link.

The summary comes from the **Link note summary prompt** (see [Configuration](configuration.md)). With
**Create link notes** off, LinkVault makes no extra call.

## File name

`<folder>/<YYYY-MM-DD> <title>.md`. The title loses `\ / : * ? " < > | # ^ [ ]`, has its whitespace
collapsed, and is cut at 60 characters on a word boundary. An empty title becomes `link`. If the
name is taken, compared without regard to case, ` 2`, ` 3` and so on are tried up to 99. After
that no link note is made and you get a notice. An existing file is never overwritten.

## Folder rules

The folder must not be empty, must not be the KB or Inbox folder or lie inside either, and must
not contain either. The settings tab refuses such a value and names the conflict. If a stored value
breaks a rule, no link note is made and you get a notice.

While link notes are on, files inside the folder are left out of note matching and the duplicate
scan, so link notes never count as KB notes.

## Duplicates

While link notes are on, a link note in the folder whose `url` matches the incoming URL (same
normalisation as the table scan) reports a duplicate naming its `kb_note`, and nothing is written.
With no match, the table scan runs as before. If you delete a link note, the scan still finds the
row. Notes outside the folder, and notes with no text `url`, are ignored.
