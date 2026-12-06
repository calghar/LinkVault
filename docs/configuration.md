# Configuration

## Providers

### Anthropic (Claude)

1. Set **Provider** to `Anthropic`
2. Get an API key from [console.anthropic.com](https://console.anthropic.com/)
3. Default model: `claude-haiku-4-5-20251001` (fast and affordable)

### Ollama (local, free)

1. Install [Ollama](https://ollama.com/) and pull a model: `ollama pull llama3.2`
2. Set **Provider** to `Ollama`
3. Adjust **Ollama host** if needed (default: `http://localhost:11434`)

Model choice matters more locally than it does with a hosted provider. The routing prompts
ask for a strict one-line reply, and instruct-tuned models follow that far more reliably
than base ones — a model that ignores the contract is read as declining every link.

### OpenRouter

1. Set **Provider** to `OpenRouter`
2. Get an API key from [openrouter.ai](https://openrouter.ai/)
3. Set **Model** to any available model (e.g. `anthropic/claude-3.5-haiku`)

### OpenAI-compatible (LM Studio, llama.cpp, vLLM, MLX, Ollama `/v1`)

For any local or LAN server that serves `POST /chat/completions`.

1. Set **Provider** to `OpenAI-compatible (local server)`
2. Pick a **Server preset**. It fills **Base URL** only. **Model** and the key stay as they are.
3. Set **Model** to the name the server reports. Leave it empty to omit `model` from requests.
4. Set **API key (optional)** only if the server needs one. It is stored under its own secret id, never sent from the Anthropic or OpenRouter key.

| Preset | Base URL | Start the server |
| --- | --- | --- |
| LM Studio (default) | `http://localhost:1234/v1` | Start the local server in LM Studio |
| llama.cpp server | `http://localhost:9931/v1` | `llama-server -m model.gguf` (default port 9931) |
| vLLM | `http://localhost:8000/v1` | `vllm serve <model>` |
| Ollama (`/v1`) | `http://localhost:11434/v1` | `ollama serve` |
| MLX | `http://localhost:8080/v1` | `mlx_lm.server --model <model>` |
| Custom | unchanged | Type your own **Base URL** |

MLX serves on port 8080 and documents no structured-output (`response_format`) support.
Switching **Provider** keeps the preset and base URL, and resets **Model** and **Custom base URL**.

On a phone or tablet, `localhost` and `127.0.0.1` are the device itself. With either as the
Ollama host or OpenAI-compatible Base URL, the settings tab shows a hint to use the LAN address of
the computer that runs the server.

A **custom base URL** (Advanced) applies to Anthropic and OpenRouter only. Ollama uses
**Ollama host**. OpenAI-compatible uses **Base URL**.

> **API keys are stored in Obsidian's secret store** (added in Obsidian 1.11.4), not in
> `data.json` — so they are never written to your vault files or synced with your notes.
> LinkVault requires **Obsidian 1.13.0 or later**. On first launch after
> upgrading, any key previously saved in `data.json` is migrated into the secret store
> automatically; if that old key was ever synced in plaintext, rotate it.

## Settings

### Knowledge base

| Setting | Description | Default |
| --- | --- | --- |
| KB folder | Folder containing KB files | `Knowledge Base` |
| Index file | Note whose auto-generated region is maintained; excluded from matching | `Index` |
| Index exclusions | Comma-separated filenames to exclude from AI matching | `Knowledge Base Index` |
| Inbox folder | Where clipped notes land | `Inbox` |
| Digest folder | Folder of the generated news digest; **Keep digest story** runs only on notes inside it. See [Keeping digest stories](web-clipper.md#keeping-digest-stories) | `Digest` |
| Table header marker | Table header string to search for | `\| Title \| Link \| Key Points \|` |
| After processing | What to do with the inbox file | `trash` |

Changing the **table header marker** changes what LinkVault searches for in existing notes
*and* what it writes into new ones, separator row included. Existing notes using the old
marker will no longer be matched into.

### AI provider

| Setting | Description | Default |
| --- | --- | --- |
| Provider | `anthropic`, `ollama`, `openrouter`, or `openai-compatible` | `anthropic` |
| API key | Provider API key (not needed for Ollama; optional for OpenAI-compatible) | — |
| Server preset | OpenAI-compatible only: fills Base URL | `lmstudio` |
| Base URL | OpenAI-compatible only: server address including `/v1` | `http://localhost:1234/v1` |
| Model | Model name | `claude-haiku-4-5-20251001` |
| Routing model | Optional smaller model used only to choose the note and section. Empty uses **Model**. Reset on provider switch. **Test connection** checks it too | — |
| Ollama host | Ollama instance URL (Ollama only) | `http://localhost:11434` |
| Context window | Tokens of context sent to Ollama, 1024–131072 (Ollama only) | `8192` |
| Keep alive | How long Ollama keeps the model loaded: `10m`, `1h`, `300` (seconds) or `-1` (forever). Empty sends nothing (Ollama only) | — |
| Custom base URL | Override the default API endpoint | — |
| Max tokens | Max tokens for LLM responses | `300` |
| Request timeout (seconds) | A request with no reply after this many seconds fails with `network_error` and is not retried; the request itself keeps running. `0` adds no timeout. Applies to every provider and **Test connection** | `0` |

Ollama requests carry `temperature: 0`, the **context window** above as `num_ctx`, and **max
tokens** as `num_predict`. Left to Ollama's own defaults these are wrong for routing: the model's
sampling temperature is tuned for open-ended generation, and the server's context window is 4096
regardless of the model's real one — large enough to silently truncate the candidate list for a KB
of any size. Raise the context window if LinkVault warns that the match prompt exceeds it.

**Keep alive** is sent as `keep_alive` only when set. A value that is not an integer or an integer
followed by `s`, `m` or `h` is ignored, and the field returns to the stored value.

### Prompts (advanced)

All prompts are customisable with template variables:

| Prompt | Variables |
| --- | --- |
| Extract prompt | `{{content}}` — must return `title`, `keypoints`, `kind` and `domain` |
| File match prompt | `{{title}}`, `{{keypoints}}`, `{{fileList}}` |
| Section match prompt | `{{title}}`, `{{keypoints}}`, `{{sectionList}}`, `{{targetFile}}` |
| New note prompt | `{{title}}`, `{{keypoints}}`, `{{content}}`, `{{fileList}}` |
| Tag prompt | `{{title}}`, `{{keypoints}}`, `{{tagList}}` — must return a JSON array of tags |
| Link note summary prompt | `{{title}}`, `{{keypoints}}`, `{{content}}`, `{{why}}` — must return `{"summary": "..."}`; used only while **Create link notes** is on (see [Link notes](link-notes.md)) |

The tag prompt sits in the "Link notes" block and runs only when **Link note tags** is "Pick with
the model". `{{tagList}}` is the 50 most used tags in the vault. See [Link notes](link-notes.md).

An unrecognised `{{variable}}` is left in the prompt verbatim rather than replaced with
nothing, so a typo is visible in the raw request under **Debug mode**.

Content sent to the LLM is truncated to a configurable limit (default: 3000 chars).

`{{keypoints}}` carries the summary plus the link's artefact kind and field —
`Prompt injection in webmail. [blog post, web security]`. Sections are usually named by artefact
kind ("Key Blogs", "Notable Papers", "Tools & Monitoring"), so without those the section step is
choosing on an axis it was never shown. An extract prompt that omits `kind` and `domain` still
works; the summary is then passed alone. The table cell always carries the summary only.

`{{fileList}}` gives each candidate on one line: its name, the description after its `[[Index]] →`
backlink, and its section headings. A note with neither is listed by name alone and stays
matchable. Replies are still resolved against note *names* only — naming a description or a
heading resolves to nothing.

The two match prompts must keep asking for the `MATCH:` / `NEW:` / `NONE` contract described
in [Routing](routing.md). A customised prompt that asks for a bare filename still works, but
only when the reply names a file *exactly* — see that page for why.

Editing a prompt opts it out of automatic updates: once its text differs from a shipped
default, LinkVault treats it as yours and never replaces it.

### Model profile

| Setting | Description | Default |
| --- | --- | --- |
| Model profile | `standard` or `small` (local models of 1B to 8B parameters) | `standard` |

`small` turns on the options below. It sends the same prompts as `standard`: prompt variants
for small models did not route more accurately in testing, so none are shipped. Switching profile
never rewrites a stored prompt, and a missing or unrecognised value behaves as `standard`.

`small` cuts an over-long table title or key points at the last space inside the limit and
adds `...`. `standard` keeps the original cut.

With `small` and Ollama, the extract and new note requests also carry a JSON schema in the
`format` field, so the reply always parses. A server that answers the schema with a 4xx status
(other than 429) is asked again once without it. File match and section match requests never
carry a schema, and `standard` request bodies are unchanged. With the `openai-compatible` provider
the same requests carry it as `response_format` (`json_schema`), except for the `mlx` preset.

**Test connection** with Ollama also checks the model and adds a hint to the notice when the model
is not installed, when **Context window** is above the model's own limit, or when the model has
8 billion parameters or fewer while the profile is `standard`. The click never changes a setting.

**Test connection** with `openai-compatible` reads `GET <base>/models`. It fails naming a model that is not listed (with up to 10 listed ids), and with an empty model it succeeds only when the server lists exactly one model, which it names. A server without `/models` (404) gets a 1-token chat call instead.

### Capture

| Setting | Description | Default |
| --- | --- | --- |
| Use clipper properties | Use Web Clipper properties in place of the extract call when possible | off |
| Detect bad pages | Leave empty clips and block or error pages in the Inbox without calling the model | off |
| Detect URL kinds | Label YouTube, arXiv, GitHub and `.pdf` links by URL, whatever the model replied | off |
| Routing rules | One rule per line, `pattern -> Note` or `pattern -> Note > Section`; matching links skip the file-match call. See [Routing](routing.md#routing-rules) | empty |
| Review note | Path of a note that lists bare-name matches, section fallbacks and links left in the Inbox; a path inside the KB or Inbox folder is refused. See [Routing](routing.md#review-note) | empty |

With **Use clipper properties** on, a note whose `title` is set and whose `description` is 20 or
more characters and differs from the title (ignoring case) is filed with that title and the
description, cut to the key-point limit, as its key points. The extract call is skipped.

Otherwise the extract and new-note prompts' `{{content}}` starts with the `site`, `author`,
`published`, `description`, `tags` and `highlights` properties that hold text or a list of text,
then the note body, all within the content truncation limit. Other value types are ignored.

With **Detect bad pages** on, a note is left in the Inbox, with no model call and whatever
**After processing** says, when its body (frontmatter excluded) has:

- fewer than 150 words and contains one of `just a moment`, `enable javascript and cookies`,
  `verify you are human`, `access denied`, `page not found` or `sign in to continue`
  (ignoring case). The notice says `blocked page: <phrase>`.
- fewer than 25 words and no such phrase. The notice says `empty page`.

A page of 150 words or more is never rejected. Short real pages can match, so the setting is off
by default.

With **Detect URL kinds** on, the link's `kind` comes from its URL when a rule matches, and the
model's `kind` is kept otherwise: `youtube.com/watch` and `youtu.be/<id>` are `video`,
`arxiv.org/abs` and `arxiv.org/pdf` are `paper`, `github.com/<owner>/<repo>` is `repo`, and any
other path ending in `.pdf` is `pdf`. The `small` profile applies the same rules whatever this
setting says, including `pdf`.
### Table row

**Row template** (default empty) sets the row written into the KB table. Empty keeps
`| title | [Link](url) | keypoints |`. Variables: `{{title}}`, `{{url}}`, `{{keypoints}}`,
`{{date}}` (local `YYYY-MM-DD`), `{{kind}}`, `{{field}}`, `{{tags}}` (inline tags of the target
note, empty if none), `{{note}}` (wikilink to the link note, empty when link notes are off).
Values have `|` and newlines escaped. An unrecognised `{{variable}}` stays verbatim.

The settings tab refuses a template that is not one line, does not start and end with `|`, lacks
`({{url}})`, or has a different cell count from the table header. A stored template that stops
validating (for example after a header change) is ignored and the built-in row is written.
Example: `| {{title}} | [Link]({{url}}) | {{keypoints}} ({{date}}) |`.

### Debug

**Debug mode** logs every prompt and raw model reply to the developer console
(Ctrl/Cmd+Shift+I) and extends notice timeouts, which is the fastest way to see why a link
was routed where it was.
