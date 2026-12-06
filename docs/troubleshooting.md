# Troubleshooting

| Message | Fix |
| --- | --- |
| "No KB files found" | Check that **KB folder** matches the actual folder name in your vault |
| "Active file is not in the Inbox folder" | Open a note inside the configured Inbox folder |
| "Cannot reach Ollama at ..." | Run `ollama serve` and check the **Ollama host** setting |
| "API key is not configured" | Enter your API key in **Settings → LinkVault** |
| "Rate limited" | The plugin retries automatically — wait a moment and try again |
| "Already filed in ..." | The URL is already in that note. One URL lives in one note; file it elsewhere by hand |
| "Could not name a note for ..." | The naming step produced nothing usable. The link stays in your Inbox — retry, or create the note yourself |
| "Left in Inbox — empty page" | **Detect bad pages** is on and the clip has under 25 words. Re-clip the page, or turn the setting off to file it anyway |
| "Left in Inbox — blocked page: ..." | **Detect bad pages** is on and the clip is a short block or error page (for example `just a moment`). Open the page, clip it again, or turn the setting off |
| "No clear section in ... — filed under ..." | The note was chosen confidently but no section fit. Move the row if it landed wrong |
| "The active file is not a note in the ... folder" | **Keep digest story** runs on a digest note. Open one, or set **Digest folder** to the folder your digest is written to |
| "No story with a link in ..." | No story in that digest note has an http or https link, so none can be kept |
| "... was not indexed in time" | Obsidian had not read the new Inbox note's properties after 10 seconds. The note stays in your Inbox; run **Process link to KB** on it |
| "Index markers are malformed" | The managed region's markers are broken. Restore both, in order, then rebuild |
| Wrong file or section matched | Enable **Debug mode** to see raw AI responses in the console (Ctrl/Cmd+Shift+I) |

## Nothing happens when running the command

If neither LinkVault command appears in the command palette, the plugin failed to load.
Open the developer console (Ctrl/Cmd+Shift+I) and look for `[LinkVault]` errors.

## An unexpected error

If a command hits an error the plugin did not expect, it shows a `LinkVault: <message>` notice.
The error is also logged to the developer console (Ctrl/Cmd+Shift+I).

## Links keep landing in the wrong note

Enable **Debug mode** and check the raw file-match reply. A model that will not follow the
`MATCH:` / `NEW:` / `NONE` contract is treated as declining every time, which shows up as
new notes being created rather than existing ones being matched. Smaller local models vary a
lot here — an instruct-tuned model follows the contract far more reliably than a base one.
The **Small local model** profile does not change the match prompt. In testing, a 3B model
misrouted a few links in 45 with either prompt, so a larger model is the first thing to try.
