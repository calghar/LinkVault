# Web Clipper setup

LinkVault processes notes from your Inbox folder. The easiest way to get links there is with
[Obsidian Web Clipper](https://obsidian.md/clipper).

The plugin reads these frontmatter properties from clipped notes:

- **`url`** (required) — the source URL, used for the link column in the KB table
- **`title`** (optional) — a fallback title if the AI extraction fails
- **`why`** (optional) — your own reason for saving the link. With link notes on, it is copied
  verbatim into the link note; a blank or missing value is left out

## Recommended template

In the Web Clipper extension, create a new template with these settings:

| Setting | Value |
| --- | --- |
| **Name** | LinkVault |
| **Path** | `Inbox` (must match your LinkVault Inbox folder setting) |
| **Note name** | `{{date\|date:"YYYY-MM-DD"}} - {{title\|safe_name}}` |

**Properties:**

| Name | Type | Value |
| --- | --- | --- |
| `date` | Date | `{{date}}` |
| `url` | Text | `{{url}}` |
| `title` | Text | `{{title}}` |
| `why` | Text | Optional. Leave the value empty and type your reason after clipping |
| `description` | Text | `{{description}}` |
| `author` | Text | `{{author}}` |
| `published` | Text | `{{published}}` |
| `site` | Text | `{{site}}` |
| `highlights` | Multitext | `{{highlights}}` |

The last five are read only when **Use clipper properties** is on (see
[Configuration](configuration.md#capture)). They are optional; a missing or empty one is skipped.

**Note content:**

```text
# {{title}}

{{content}}

[Source]({{url}})
```

The note content is what the AI reads to extract a summary and determine which KB file and
section the link belongs to. Richer content (full article text) produces better matching
than a bare URL — and it also feeds the naming step when no existing note fits, so a thin
clip yields a weaker note name.

## Keeping digest stories

**Keep digest story** files a story from a generated news digest without clipping it. The
digest lives in the **Digest folder** (default `Digest`): one folder per day holding
`000 Overview.md` and one note per section, each story a `## ` heading followed by a
`[Feed](url) · published` line, a TL;DR paragraph ending in a `^story-…` block id, and an
optional `> [!abstract]- Details` callout of `> - ` bullets.

1. Open a section note, or the day's `000 Overview`, and run **"LinkVault: Keep digest story"**.
2. Pick a story. The list shows each story's title and feed. In edit mode, the story under the
   cursor (or the story link under it, in the overview) comes first. Stories whose source line
   has no http or https link are not listed.
3. LinkVault writes `<Inbox folder>/<title>.md` with the `url`, `title`, `description` (the
   TL;DR), `site` (the feed) and `published` properties above, and a body of the TL;DR, the
   details bullets and a `[Source](url)` line. It then files that note as **Process link to KB**
   does, with the same confirmation and notices.

A story already filed in the KB leaves no Inbox note behind. Any other note left unfiled stays
in the Inbox for **Process all inbox notes**. **Undo last filing** undoes a kept story.
`description` is left out when the digest says `*Summary unavailable.*`; with **Detect bad
pages** on, such a story with no details is left in the Inbox as an empty page. The note never
contains the Templater delimiters `<%` or `%>`.
