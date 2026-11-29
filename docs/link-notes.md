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
| `summary` | The extracted key points |
| `why` | The Inbox `why` property, verbatim; left out when the Inbox note has none |
| `kind` | The extracted kind, such as `repo` |
| `field` | The extracted domain |
| `tags` | `[]` unless **Link note tags** is on, see below |
| `status` | `unread` |
| `date_saved` | Local date, `YYYY-MM-DD` |
| `kb_note` | A quoted wikilink to the KB note, for example `"[[Cloud-Security]]"` |

The body holds the summary and a `[Source](url)` link.

## Tags

**Link note tags** sets the `tags` property. Tags are written to the link note only. A KB note is
never changed beyond its new row.

| Mode | `tags` |
| --- | --- |
| Off (default) | `[]` |
| Inherit | The tags of the KB note the link was filed in, from its frontmatter and its inline `#tags` |
| Pick with the model | Up to three tags the model picks from the 50 most used tags in the vault |

Tags are written without `#` and in lower case, and nested tags such as `a/b` are kept. Only tags
already used by some note in the vault are written, so a pick outside the list is dropped.

The model mode makes one extra model call per link, and only in that mode. It uses the **Tag
prompt** setting (`{{title}}`, `{{keypoints}}`, `{{tagList}}`). The reply may be a JSON array or a
comma list. If the call fails or no tag fits, `tags` is `[]` and the link note is still written.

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

## Base file

The first link note also creates `<folder>/LinkVault.base`, an Obsidian Bases file with three table
views: "All links", "Unread over 7 days" (`status` is `unread` and `date_saved` is older than 7
days) and "By KB note". Bases needs Obsidian 1.9 or later with the Bases core plugin on.

LinkVault never writes to an existing `LinkVault.base`, so your edits are safe. If you delete the
file, the next link note creates it again. A failure to create it never fails the link note.

## Reading status

Two commands work on link notes, meaning markdown files inside the link notes folder:

- **Open random unread link** opens one link note with `status: unread`, chosen at random. With none
  left it shows a notice and opens nothing.
- **Mark link as read** sets `status` to `read` on the active link note and changes no other
  property. On any other file it shows a notice and writes nothing.

Both work while **Create link notes** is off. A link note moved outside the folder is ignored.
