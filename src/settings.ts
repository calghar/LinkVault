import { App, Notice, Platform, PluginSettingTab, Setting, SecretComponent } from "obsidian";
import type { SettingDefinitionItem, SettingDefinitionRender } from "obsidian";
import type LinkVaultPlugin from "./main";
import { MOBILE_HOST_HINT, needsMobileHostHint } from "./mobile-hint";
import { LLMError } from "./llm";
import { testConnectionLines } from "./routing-model";
import {
	readApiKey,
	writeApiKey,
	clearApiKey,
	SECRET_ID,
	OPENAI_COMPAT_SECRET_ID,
} from "./secrets";
import { parseRules } from "./rules";
import { reviewPathAllowed } from "./review";
import { validateLinkNotesFolder } from "./link-notes/paths";
import { SUMMARY_MAX_CHARS } from "./link-notes/summary";
import { validateRowTemplate } from "./row-template";

export type LLMProviderType =
	| "anthropic"
	| "ollama"
	| "openrouter"
	| "openai-compatible";
export type OpenAICompatPreset =
	| "lmstudio"
	| "llamacpp"
	| "vllm"
	| "ollama"
	| "mlx"
	| "custom";
export type AfterProcessing = "trash" | "keep";
export type ModelProfile = "standard" | "small";
export type LinkNoteTagMode = "off" | "inherit" | "llm";

export interface LinkVaultSettings {
	// Knowledge Base
	kbFolder: string;
	kbIndexExclusions: string;
	indexFile: string;
	inboxFolder: string;
	headerMarker: string;
	afterProcessing: AfterProcessing;

	// AI Provider
	// The API key is NOT stored here — it lives in Obsidian's secret store (see src/secrets.ts).
	provider: LLMProviderType;
	model: string;
	ollamaHost: string;
	ollamaNumCtx: number;
	customBaseUrl: string;
	maxTokens: number;
	// Seconds before a request fails with network_error; 0 sets no timer.
	requestTimeoutSeconds: number;
	openaiCompatBaseUrl: string;
	openaiCompatPreset: OpenAICompatPreset;
	routingModel: string;

	// Prompts
	extractPrompt: string;
	fileMatchPrompt: string;
	sectionMatchPrompt: string;
	newNotePrompt: string;
	contentTruncateChars: number;

	// Model profile
	modelProfile: ModelProfile;

	// Debug
	debugMode: boolean;

	// Capture
	useClipperProperties: boolean;
	detectBadPages: boolean;
	routingRules: string;
	confirmFiling: "off" | "new-notes" | "all";
	reviewNotePath: string;
	detectUrlKinds: boolean;
	// Ollama keep-alive: "" leaves the field out of the request.
	ollamaKeepAlive: string;

	// Link notes
	createLinkNotes: boolean;
	linkNotesFolder: string;
	linkNoteTags: LinkNoteTagMode;
	tagPrompt: string;
	linkNoteSummaryPrompt: string;

	// Table row; empty means the built-in row.
	rowTemplate: string;
	relatedLinks: boolean;
}

export const DEFAULT_MODELS: Record<LLMProviderType, string> = {
	anthropic: "claude-haiku-4-5-20251001",
	ollama: "llama3.2",
	openrouter: "anthropic/claude-3.5-haiku",
	"openai-compatible": "",
};

// A null baseUrl (custom) keeps the stored URL. Ports: each server's own docs.
export const OPENAI_COMPAT_PRESETS: Record<
	OpenAICompatPreset,
	{ label: string; baseUrl: string | null }
> = {
	lmstudio: { label: "LM Studio", baseUrl: "http://localhost:1234/v1" },
	llamacpp: { label: "llama.cpp server", baseUrl: "http://localhost:9931/v1" },
	vllm: { label: "vLLM", baseUrl: "http://localhost:8000/v1" },
	ollama: { label: "Ollama (/v1)", baseUrl: "http://localhost:11434/v1" },
	mlx: { label: "MLX (mlx_lm.server)", baseUrl: "http://localhost:8080/v1" },
	custom: { label: "Custom", baseUrl: null },
};

// Model names and the URL override belong to one provider, so a switch clears them.
export function applyProviderSwitch(
	settings: LinkVaultSettings,
	provider: LLMProviderType
): LinkVaultSettings {
	const model = DEFAULT_MODELS[provider];
	return { ...settings, provider, model, customBaseUrl: "", routingModel: "" };
}

export function applyPreset(
	settings: LinkVaultSettings,
	preset: OpenAICompatPreset
): LinkVaultSettings {
	const { baseUrl } = OPENAI_COMPAT_PRESETS[preset];
	return {
		...settings,
		openaiCompatPreset: preset,
		openaiCompatBaseUrl: baseUrl ?? settings.openaiCompatBaseUrl,
	};
}

export const DEFAULT_SETTINGS: LinkVaultSettings = {
	kbFolder: "Knowledge Base",
	kbIndexExclusions: "Knowledge Base Index",
	indexFile: "Index",
	inboxFolder: "Inbox",
	headerMarker: "| Title | Link | Key Points |",
	afterProcessing: "trash",

	provider: "anthropic",
	model: DEFAULT_MODELS.anthropic,
	ollamaHost: "http://localhost:11434",
	ollamaNumCtx: 8192,
	customBaseUrl: "",
	maxTokens: 300,
	requestTimeoutSeconds: 0,
	openaiCompatBaseUrl: "http://localhost:1234/v1",
	openaiCompatPreset: "lmstudio",
	routingModel: "",

	extractPrompt: `Extract metadata from this saved link or post.
Reply ONLY with valid JSON — no markdown fences, no explanation.

{"title": "descriptive title under 60 chars", "keypoints": "one sentence summary under 80 chars", "kind": "one of: paper, tool, repo, blog post, course, job posting, advisory, report, reference", "domain": "the field it belongs to, three words or fewer"}

Content:
{{content}}`,

	fileMatchPrompt: `You are filing a saved link into a knowledge base. Each file below covers ONE specific topic.

Each line is a file: its name, then what it collects, then the sections it holds.

Files:
{{fileList}}

Link: "{{title}} — {{keypoints}}"

A file is a match ONLY if the link is squarely about that file's topic. A link that merely
touches the topic, or that covers many topics with no single focus, is NOT a match.

Reply with exactly one line, one of these three forms:
MATCH: <exact filename from the list above>
NEW: <short hyphenated topic name you invent for this link>
NONE

Use NONE if the link has no single clear topic, or if you are unsure.
No explanation. No other text.`,

	sectionMatchPrompt: `You are filing a saved link into one section of the note "{{targetFile}}".

Sections:
{{sectionList}}

Link: "{{title}} — {{keypoints}}"

A section is a match ONLY if the link is squarely about that section's subject.

Reply with exactly one line, one of these two forms:
MATCH: <exact section name from the list above>
NONE

Use NONE if no section clearly fits, or if you are unsure.
No explanation. No other text.`,

	newNotePrompt: `You are creating a new note in a knowledge base. No existing note covers this link.

Existing notes:
{{fileList}}

Link title: {{title}}
Summary: {{keypoints}}
Note content:
{{content}}

Name a BROAD SUBJECT AREA for the new note, at the same level of generality as the existing
notes above. This note will collect many links on that subject over time, so name the field
the link belongs to — never this one link, and never the event it reports.

Ask yourself: "what shelf does this belong on?" A link about one company's valuation goes on
the shelf for that company's industry, not a shelf called Valuations. A link about one CVE goes
on the shelf for that technology, not a shelf called Vulnerabilities. Leave out any word naming
an event, a metric, or a piece of analysis.

Also give a heading for the note's first section, describing what kind of link this is. Existing
notes use headings like "Attack Research", "Tools & Monitoring", "Key Blogs", "Industry Reports".
Write the heading with normal spaces between words — hyphens belong in the note name, not here.

Reply ONLY with valid JSON — no markdown fences, no explanation:
{"name": "Broad-Subject-Name", "tags": ["tag-one","tag-two","tag-three"], "description": "one line saying what this note collects", "section": "Section Heading"}`,

	contentTruncateChars: 3000,
	debugMode: false,

	useClipperProperties: false,
	detectBadPages: false,
	routingRules: "",
	confirmFiling: "off",
	reviewNotePath: "",
	detectUrlKinds: false,
	modelProfile: "standard",
	ollamaKeepAlive: "",

	createLinkNotes: false,
	linkNotesFolder: "Links",
	linkNoteTags: "off",
	tagPrompt: `Pick tags for this saved link from the list of existing tags. Use only tags from the list. Pick at most three, or none if no tag fits.

Title: {{title}}
Key points: {{keypoints}}

Existing tags: {{tagList}}

Reply ONLY with a JSON array of tags, for example ["tag-one","tag-two"]. Reply [] if none fit.`,
	linkNoteSummaryPrompt: `You are writing the summary for a saved link's note.

Link title: {{title}}
Key points: {{keypoints}}
Page content:
{{content}}

Write one or two plain sentences, at most ${SUMMARY_MAX_CHARS} characters: what the link is about, then one
concrete detail from the page. Do not repeat the title. Do not guess why the reader saved it.

Reply ONLY with valid JSON — no markdown fences, no explanation:
{"summary": "..."}`,

	rowTemplate: "",
	relatedLinks: false,
};

const ROUTING_RULES_DESC =
	"One rule per line: pattern -> Note, or pattern -> Note > Section. Lines starting with # are comments.";
const ROUTING_RULES_PLACEHOLDER = "github.com -> Tools-Resources\n*.arxiv.org -> AI-Security > Papers";

// Appends the line number of every rule that will be ignored, for the settings tab.
export function ruleDescription(text: string): string {
	const errors = parseRules(text).errors.map((e) => `Line ${e.line}: ${e.reason}`);
	return errors.length === 0
		? ROUTING_RULES_DESC
		: `${ROUTING_RULES_DESC} Ignored: ${errors.join("; ")}.`;
}

// An integer (seconds, negative keeps the model loaded) or an integer with an s, m or h unit.
const KEEP_ALIVE_PATTERN = /^-?\d+[smh]?$/;

export function isValidKeepAlive(value: string): boolean {
	return KEEP_ALIVE_PATTERN.test(value);
}

// Ollama allocates a KV cache proportional to num_ctx, so an unbounded value can exhaust the
// memory of the machine serving it.
export const MIN_NUM_CTX = 1024;
export const MAX_NUM_CTX = 131072;

// A settings row: `render` fills the row the framework (or the pre-1.13 fallback) hands in.
type Row = Omit<SettingDefinitionRender, "render"> & { render: (setting: Setting) => void };
type Section = { heading: string; collapsed?: boolean; rows: Row[] };

const isVisible = (visible: Row["visible"]): boolean =>
	typeof visible === "function" ? visible() : (visible ?? true);

export class LinkVaultSettingTab extends PluginSettingTab {
	plugin: LinkVaultPlugin;

	constructor(app: App, plugin: LinkVaultPlugin) {
		super(app, plugin);
		this.plugin = plugin;
		// styles.css scopes the tab's rules to this class on both render paths.
		this.containerEl.addClass("linkvault-settings");
	}

	private secretId(): string {
		return this.plugin.settings.provider === "openai-compatible"
			? OPENAI_COMPAT_SECRET_ID
			: SECRET_ID;
	}

	private providerIs(...providers: LLMProviderType[]): boolean {
		return providers.includes(this.plugin.settings.provider);
	}

	// The store can throw; this runs while the plugin loads, so a throw must not escape.
	private keyIsSet(id: string): boolean {
		try {
			return readApiKey(this.app, id) !== null;
		} catch {
			return false;
		}
	}

	// 1.13+ rebuilds from getSettingDefinitions(); older Obsidian has no update().
	private rerender(): void {
		if (typeof this.update === "function") {
			this.update();
		} else {
			this.display();
		}
	}

	private sections(): Section[] {
		const { settings } = this.plugin;
		const keyId = this.secretId();
		const keyIsSet = this.keyIsSet(keyId);
		const folderDesc = "Folder for link notes. Must be outside the KB and inbox folders.";
		const rowDesc =
			"Row written into the KB table; empty keeps | title | [Link](url) | keypoints |. Must keep ({{url}}) and the header's cell count. Variables: {{title}}, {{url}}, {{keypoints}}, {{date}}, {{kind}}, {{field}}, {{tags}}, {{note}}";
		const kbRows: Row[] = [
			{
				name: "KB folder",
				desc: "Folder containing your knowledge base index files.",
				aliases: ["knowledge base", "folder"],
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("Knowledge base")
							.setValue(this.plugin.settings.kbFolder)
							.onChange(async (value) => {
								this.plugin.settings.kbFolder = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "Index exclusions",
				desc: "Comma-separated filenames to exclude from AI matching (without extension).",
				aliases: ["exclude", "index"],
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("Knowledge base index")
							.setValue(this.plugin.settings.kbIndexExclusions)
							.onChange(async (value) => {
								this.plugin.settings.kbIndexExclusions = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},

			{
				name: "Index file",
				desc: "Index note (without extension) whose auto-generated region LinkVault maintains. Excluded from AI matching.",
				aliases: ["index"],
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("Index")
							.setValue(this.plugin.settings.indexFile)
							.onChange(async (value) => {
								this.plugin.settings.indexFile = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "Inbox folder",
				desc: "Folder where clipped notes land.",
				aliases: ["clipped", "folder"],
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("Inbox")
							.setValue(this.plugin.settings.inboxFolder)
							.onChange(async (value) => {
								this.plugin.settings.inboxFolder = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "Table header marker",
				desc: "The table header string to search for in KB files.",
				aliases: ["header", "table"],
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("| title | link | key points |")
							.setValue(this.plugin.settings.headerMarker)
							.onChange(async (value) => {
								this.plugin.settings.headerMarker = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "After processing",
				desc: "What to do with the inbox file after processing.",
				aliases: ["trash", "keep", "inbox"],
				render: (setting) => {
					setting.addDropdown((dropdown) =>
						dropdown
							.addOption("trash", "Move to trash")
							.addOption("keep", "Keep file")
							.setValue(this.plugin.settings.afterProcessing)
							.onChange(async (value) => {
								this.plugin.settings.afterProcessing = value as AfterProcessing;
								await this.plugin.saveSettings();
							})
					);
				},
			},
		];

		const providerRows: Row[] = [
			{
				name: "Provider",
				desc: "Select the LLM provider to use.",
				aliases: ["anthropic", "claude", "ollama", "openrouter", "llm", "model"],
				render: (setting) => {
					setting.addDropdown((dropdown) =>
						dropdown
							.addOption("anthropic", "Anthropic (Claude)")
							.addOption("ollama", "Ollama (local)")
							.addOption("openrouter", "OpenRouter")
							.addOption("openai-compatible", "OpenAI-compatible (local server)")
							.setValue(this.plugin.settings.provider)
							.onChange(async (value) => {
								Object.assign(
									this.plugin.settings,
									applyProviderSwitch(this.plugin.settings, value as LLMProviderType)
								);
								await this.plugin.saveSettings();
								this.rerender();
							})
					);
				},
			},
			{
				name: "Local address on mobile",
				desc: MOBILE_HOST_HINT,
				visible: () => needsMobileHostHint(this.plugin.settings, Platform.isMobileApp),
				render: () => undefined,
			},
			{
				name: "Server preset",
				desc: "Fills the base URL. Model and key stay as they are.",
				aliases: ["lm studio", "llama.cpp", "vllm", "mlx", "local server"],
				visible: () => this.providerIs("openai-compatible"),
				render: (setting) => {
					setting.addDropdown((dropdown) => {
						for (const [id, { label }] of Object.entries(OPENAI_COMPAT_PRESETS)) {
							dropdown.addOption(id, label);
						}
						dropdown.setValue(settings.openaiCompatPreset).onChange(async (value) => {
							Object.assign(settings, applyPreset(settings, value as OpenAICompatPreset));
							await this.plugin.saveSettings();
							this.rerender();
						});
					});
				},
			},
			{
				name: "Base URL",
				desc: "Server address up to and including /v1.",
				aliases: ["server", "endpoint", "openai"],
				visible: () => this.providerIs("openai-compatible"),
				render: (setting) => {
					setting.addText((text) =>
						text.setValue(settings.openaiCompatBaseUrl).onChange(async (value) => {
							settings.openaiCompatBaseUrl = value;
							await this.plugin.saveSettings();
						})
					);
				},
			},
			{
				name: keyId === SECRET_ID ? "API key" : "API key (optional)",
				desc: keyIsSet
					? "A key is set. Enter a new value to replace it, or clear it. Stored in Obsidian's secret store, not data.json."
					: "No key set. Enter your API key. Stored in Obsidian's secret store, not data.json.",
				aliases: ["key", "secret", "token"],
				visible: () => !this.providerIs("ollama"),
				render: (setting) => {
					// Masked secret input; never seeded with the stored value.
					new SecretComponent(this.app, setting.controlEl).onChange((value) => {
						if (value.length === 0) return;
						try {
							writeApiKey(this.app, value, keyId);
						} catch (err) {
							new Notice(
								`LinkVault: could not save key: ${err instanceof Error ? err.message : String(err)}`
							);
						}
					});

					setting.addExtraButton((button) =>
						button
							.setIcon("x")
							.setTooltip("Clear key")
							.setDisabled(!keyIsSet)
							.onClick(() => {
								clearApiKey(this.app, keyId);
								this.rerender();
							})
					);
				},
			},
			{
				name: "Model",
				desc: "Model name to use for LLM calls.",
				aliases: ["llm"],
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder(DEFAULT_MODELS[this.plugin.settings.provider])
							.setValue(this.plugin.settings.model)
							.onChange(async (value) => {
								this.plugin.settings.model = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "Routing model",
				desc: "Optional smaller model for choosing the note and section. Empty uses the model above.",
				aliases: ["model", "routing", "section"],
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("Same as model")
							.setValue(this.plugin.settings.routingModel)
							.onChange(async (value) => {
								this.plugin.settings.routingModel = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "Ollama host",
				desc: "The host URL for your Ollama instance.",
				aliases: ["ollama", "server", "url"],
				visible: () => this.providerIs("ollama"),
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("http://localhost:11434")
							.setValue(this.plugin.settings.ollamaHost)
							.onChange(async (value) => {
								this.plugin.settings.ollamaHost = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "Context window",
				desc: `Tokens of context sent to Ollama (num_ctx). Raise it if the KB folder outgrows it. ${MIN_NUM_CTX}–${MAX_NUM_CTX}.`,
				aliases: ["ollama", "num_ctx", "context"],
				visible: () => this.providerIs("ollama"),
				render: (setting) => {
					setting.addText((text) => {
						text.setPlaceholder(String(DEFAULT_SETTINGS.ollamaNumCtx))
							.setValue(String(this.plugin.settings.ollamaNumCtx))
							.onChange(async (value) => {
								const num = Number.parseInt(value, 10);
								if (!Number.isNaN(num) && num >= MIN_NUM_CTX && num <= MAX_NUM_CTX) {
									this.plugin.settings.ollamaNumCtx = num;
									await this.plugin.saveSettings();
								}
							});
						// Out-of-range input is ignored, so on blur the field is put back to what is
						// actually stored — otherwise it keeps showing a value that was never saved.
						text.inputEl.addEventListener("blur", () => {
							text.setValue(String(this.plugin.settings.ollamaNumCtx));
						});
					});
				},
			},
			{
				name: "Keep alive",
				desc: "How long Ollama keeps the model loaded, for example 10m, 1h, 300 (seconds) or -1 (forever). Empty uses the server default.",
				aliases: ["ollama", "keep_alive", "unload"],
				visible: () => this.providerIs("ollama"),
				render: (setting) => {
					setting.addText((text) => {
						text.setPlaceholder("10m")
							.setValue(this.plugin.settings.ollamaKeepAlive)
							.onChange(async (value) => {
								const trimmed = value.trim();
								if (trimmed === "" || isValidKeepAlive(trimmed)) {
									this.plugin.settings.ollamaKeepAlive = trimmed;
									await this.plugin.saveSettings();
								}
							});
						// Invalid input is ignored, so on blur the field shows what is stored.
						text.inputEl.addEventListener("blur", () => {
							text.setValue(this.plugin.settings.ollamaKeepAlive);
						});
					});
				},
			},
			{
				name: "Custom base URL",
				desc: "Override the default OpenRouter API base URL.",
				aliases: ["openrouter", "endpoint", "url"],
				visible: () => this.providerIs("openrouter"),
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("https://openrouter.ai/api/v1")
							.setValue(this.plugin.settings.customBaseUrl)
							.onChange(async (value) => {
								this.plugin.settings.customBaseUrl = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "Max tokens",
				desc: "Maximum tokens for LLM responses.",
				aliases: ["tokens", "response length"],
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("300")
							.setValue(String(this.plugin.settings.maxTokens))
							.onChange(async (value) => {
								const num = Number.parseInt(value, 10);
								if (!Number.isNaN(num) && num > 0) {
									this.plugin.settings.maxTokens = num;
									await this.plugin.saveSettings();
								}
							})
					);
				},
			},
			{
				name: "Request timeout (seconds)",
				desc: "0 waits as long as the server takes. A request that takes longer fails with a network error and is not retried.",
				aliases: ["timeout", "network error", "retry"],
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("0")
							.setValue(String(this.plugin.settings.requestTimeoutSeconds))
							.onChange(async (value) => {
								const num = Number(value);
								if (value.trim() !== "" && Number.isFinite(num) && num >= 0) {
									this.plugin.settings.requestTimeoutSeconds = num;
									await this.plugin.saveSettings();
								}
							})
					);
				},
			},
			{
				name: "Test connection",
				desc: "Verify that the LLM provider is reachable.",
				aliases: ["connection", "check", "provider"],
				render: (setting) => {
					setting.addButton((button) =>
						button
							.setButtonText("Test connection")
							.setCta()
							.onClick(async () => {
								button.buttonEl.addClass("linkvault-test-btn", "is-loading");
								button.setDisabled(true);
								button.setButtonText("Testing...");
								try {
									const lines = await testConnectionLines(this.app, this.plugin.settings);
									new Notice(lines.join("\n"));
								} catch (err) {
									const msg =
										err instanceof LLMError
											? `${err.code}: ${err.message}`
											: err instanceof Error
												? err.message
												: String(err);
									new Notice(`Connection failed: ${msg}`);
								} finally {
									button.buttonEl.removeClass("is-loading");
									button.setDisabled(false);
									button.setButtonText("Test connection");
								}
							})
					);
				},
			},
			{
				name: "Model profile",
				desc: "The small profile suits local models with 1 to 8 billion parameters. It adds structured output on Ollama, word-boundary cuts and URL-based kinds. Prompts stay the same.",
				aliases: ["small", "local model", "profile"],
				render: (setting) => {
					setting.addDropdown((dropdown) =>
						dropdown
							.addOption("standard", "Standard")
							.addOption("small", "Small local model")
							.setValue(this.plugin.settings.modelProfile)
							.onChange(async (value) => {
								this.plugin.settings.modelProfile = value as ModelProfile;
								await this.plugin.saveSettings();
							})
					);
				},
			},
		];

		const advancedRows: Row[] = [
			{
				name: "Custom base URL",
				desc: "Override the default API endpoint URL (leave empty for default).",
				aliases: ["endpoint", "url", "proxy"],
				visible: () => !this.providerIs("openrouter", "openai-compatible"),
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("https://...")
							.setValue(this.plugin.settings.customBaseUrl)
							.onChange(async (value) => {
								this.plugin.settings.customBaseUrl = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
		];

		const promptRows: Row[] = [
			{
				name: "Extract prompt",
				desc: "Prompt to extract title and keypoints. Variables: {{content}}",
				aliases: ["prompt", "title", "key points"],
				render: (setting) => {
					setting.addTextArea((text) => {
						text.inputEl.rows = 8;
						text.inputEl.cols = 50;
						text.inputEl.addClass("linkvault-prompt");
						text.setPlaceholder(DEFAULT_SETTINGS.extractPrompt)
							.setValue(this.plugin.settings.extractPrompt)
							.onChange(async (value) => {
								this.plugin.settings.extractPrompt = value;
								await this.plugin.saveSettings();
							});
					});
				},
			},
			{
				name: "File match prompt",
				desc: "Prompt to match content to a Kb file. Variables: {{title}}, {{keypoints}}, {{fileList}}",
				aliases: ["prompt", "routing", "note"],
				render: (setting) => {
					setting.addTextArea((text) => {
						text.inputEl.rows = 8;
						text.inputEl.cols = 50;
						text.inputEl.addClass("linkvault-prompt");
						text.setPlaceholder(DEFAULT_SETTINGS.fileMatchPrompt)
							.setValue(this.plugin.settings.fileMatchPrompt)
							.onChange(async (value) => {
								this.plugin.settings.fileMatchPrompt = value;
								await this.plugin.saveSettings();
							});
					});
				},
			},
			{
				name: "Section match prompt",
				desc: "Prompt to match content to a section. Variables: {{title}}, {{keypoints}}, {{sectionList}}",
				aliases: ["prompt", "routing", "heading"],
				render: (setting) => {
					setting.addTextArea((text) => {
						text.inputEl.rows = 8;
						text.inputEl.cols = 50;
						text.inputEl.addClass("linkvault-prompt");
						text.setPlaceholder(DEFAULT_SETTINGS.sectionMatchPrompt)
							.setValue(this.plugin.settings.sectionMatchPrompt)
							.onChange(async (value) => {
								this.plugin.settings.sectionMatchPrompt = value;
								await this.plugin.saveSettings();
							});
					});
				},
			},
			{
				name: "New note prompt",
				desc: "Prompt to name a new note when no existing note matches. Must return JSON with name, tags, and description. Variables: {{title}}, {{keypoints}}, {{content}}, {{fileList}}",
				aliases: ["prompt", "new note", "name"],
				render: (setting) => {
					setting.addTextArea((text) => {
						text.inputEl.rows = 8;
						text.inputEl.cols = 50;
						text.inputEl.addClass("linkvault-prompt");
						text.setPlaceholder(DEFAULT_SETTINGS.newNotePrompt)
							.setValue(this.plugin.settings.newNotePrompt)
							.onChange(async (value) => {
								this.plugin.settings.newNotePrompt = value;
								await this.plugin.saveSettings();
							});
					});
				},
			},
			{
				name: "Content truncation (chars)",
				desc: "Maximum characters of note content sent to the LLM.",
				aliases: ["truncate", "length", "characters"],
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("3000")
							.setValue(String(this.plugin.settings.contentTruncateChars))
							.onChange(async (value) => {
								const num = Number.parseInt(value, 10);
								if (!Number.isNaN(num) && num > 0) {
									this.plugin.settings.contentTruncateChars = num;
									await this.plugin.saveSettings();
								}
							})
					);
				},
			},
		];

		const captureRows: Row[] = [
			{
				name: "Use clipper properties",
				desc: "Add the clipper's site, author, published, description, tags and highlights to the content sent to the model. A description of 20+ characters is filed as the key points with no extract call.",
				aliases: ["web clipper", "properties", "description"],
				render: (setting) => {
					setting.addToggle((toggle) =>
						toggle
							.setValue(this.plugin.settings.useClipperProperties)
							.onChange(async (value) => {
								this.plugin.settings.useClipperProperties = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "Detect bad pages",
				desc: "Leave empty clips and block or error pages in the inbox without calling the model.",
				aliases: ["empty clips", "error pages", "blocked"],
				render: (setting) => {
					setting.addToggle((toggle) =>
						toggle
							.setValue(this.plugin.settings.detectBadPages)
							.onChange(async (value) => {
								this.plugin.settings.detectBadPages = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "Detect URL kinds",
				desc: "Label YouTube, arXiv, GitHub and .pdf links as video, paper, repo and pdf, whatever the model replied.",
				aliases: ["youtube", "arxiv", "github", "pdf", "kind"],
				render: (setting) => {
					setting.addToggle((toggle) =>
						toggle
							.setValue(this.plugin.settings.detectUrlKinds)
							.onChange(async (value) => {
								this.plugin.settings.detectUrlKinds = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "Routing rules",
				desc: ruleDescription(settings.routingRules),
				aliases: ["rules", "route", "pattern"],
				render: (setting) => {
					setting.addTextArea((text) => {
						text.inputEl.rows = 4;
						text.inputEl.cols = 50;
						text.setPlaceholder(ROUTING_RULES_PLACEHOLDER)
							.setValue(this.plugin.settings.routingRules)
							.onChange(async (value) => {
								this.plugin.settings.routingRules = value;
								setting.setDesc(ruleDescription(value));
								await this.plugin.saveSettings();
							});
					});
				},
			},
			{
				name: "Confirm before filing",
				desc: "New notes asks before a new note is created. All also lets you change the section, title and key points before anything is written. A batch never asks and leaves such notes in the inbox.",
				aliases: ["confirm", "ask", "review"],
				render: (setting) => {
					setting.addDropdown((dropdown) =>
						dropdown
							.addOption("off", "Off")
							.addOption("new-notes", "New notes")
							.addOption("all", "All")
							.setValue(this.plugin.settings.confirmFiling)
							.onChange(async (value) => {
								this.plugin.settings.confirmFiling = value as LinkVaultSettings["confirmFiling"];
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "Review note",
				desc: "Path of a note that lists bare-name matches, section fallbacks, missing rule sections and links left in the inbox. Empty turns it off. A path inside the knowledge base or inbox folder is refused.",
				aliases: ["review", "path", "inbox"],
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("Review.md")
							.setValue(this.plugin.settings.reviewNotePath)
							.onChange(async (value) => {
								const { kbFolder, inboxFolder } = this.plugin.settings;
								if (!reviewPathAllowed(value, kbFolder, inboxFolder)) {
									new Notice("LinkVault: the review note cannot be inside the knowledge base or inbox folder.");
									return;
								}
								this.plugin.settings.reviewNotePath = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
		];

		const debugRows: Row[] = [
			{
				name: "Debug mode",
				desc: "Log detailed information to console for troubleshooting.",
				aliases: ["debug", "console", "log"],
				render: (setting) => {
					setting.addToggle((toggle) =>
						toggle
							.setValue(this.plugin.settings.debugMode)
							.onChange(async (value) => {
								this.plugin.settings.debugMode = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
		];

		const linkNoteRows: Row[] = [
			{
				name: "Create link notes",
				desc: "Write one note per filed link, with properties, into the link notes folder.",
				aliases: ["link note", "properties"],
				render: (setting) => {
					setting.addToggle((toggle) =>
						toggle
							.setValue(this.plugin.settings.createLinkNotes)
							.onChange(async (value) => {
								this.plugin.settings.createLinkNotes = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "Link notes folder",
				desc: folderDesc,
				aliases: ["link note", "folder", "links"],
				render: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder(DEFAULT_SETTINGS.linkNotesFolder)
							.setValue(this.plugin.settings.linkNotesFolder)
							.onChange(async (value) => {
								const error = validateLinkNotesFolder({
									...this.plugin.settings,
									linkNotesFolder: value,
								});
								setting.setDesc(error ?? folderDesc);
								if (error) return;
								this.plugin.settings.linkNotesFolder = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "Link note tags",
				desc: "Off writes no tags. Inherit copies the tags of the KB note the link was filed in. LLM asks the model to pick up to three. Only tags already used in the vault are written.",
				aliases: ["tags", "inherit", "link note"],
				render: (setting) => {
					setting.addDropdown((dropdown) =>
						dropdown
							.addOption("off", "Off")
							.addOption("inherit", "Inherit from KB note")
							.addOption("llm", "Pick with the model")
							.setValue(this.plugin.settings.linkNoteTags)
							.onChange(async (value) => {
								this.plugin.settings.linkNoteTags = value as LinkNoteTagMode;
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "Tag prompt",
				desc: "Prompt for the model tag mode. Must return a JSON array of tags. Variables: {{title}}, {{keypoints}}, {{tagList}}",
				aliases: ["prompt", "tags"],
				render: (setting) => {
					setting.addTextArea((text) => {
						text.inputEl.rows = 8;
						text.inputEl.cols = 50;
						text.inputEl.addClass("linkvault-prompt");
						text.setPlaceholder(DEFAULT_SETTINGS.tagPrompt)
							.setValue(this.plugin.settings.tagPrompt)
							.onChange(async (value) => {
								this.plugin.settings.tagPrompt = value;
								await this.plugin.saveSettings();
							});
					});
				},
			},
			{
				name: "Link note summary prompt",
				desc: "Prompt for the link note summary; one extra call per link while link notes are on. Must return JSON with summary. Variables: {{title}}, {{keypoints}}, {{content}}, {{why}}",
				aliases: ["prompt", "summary"],
				render: (setting) => {
					setting.addTextArea((text) => {
						text.inputEl.rows = 8;
						text.inputEl.cols = 50;
						text.inputEl.addClass("linkvault-prompt");
						text.setPlaceholder(DEFAULT_SETTINGS.linkNoteSummaryPrompt)
							.setValue(this.plugin.settings.linkNoteSummaryPrompt)
							.onChange(async (value) => {
								this.plugin.settings.linkNoteSummaryPrompt = value;
								await this.plugin.saveSettings();
							});
					});
				},
			},
		];

		const tableRowRows: Row[] = [
			{
				name: "Row template",
				desc: rowDesc,
				aliases: ["row", "table", "template"],
				render: (setting) => {
					setting.addTextArea((text) =>
						text
							.setPlaceholder("| {{title}} | [Link]({{url}}) | {{keypoints}} |")
							.setValue(this.plugin.settings.rowTemplate)
							.onChange(async (value) => {
								const error = validateRowTemplate(value, this.plugin.settings.headerMarker);
								setting.setDesc(error ?? rowDesc);
								if (error) return;
								this.plugin.settings.rowTemplate = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
			{
				name: "Related links",
				desc: "List up to five link notes that share a tag or KB note in each new link note.",
				aliases: ["related", "link note"],
				render: (setting) => {
					setting.addToggle((toggle) =>
						toggle
							.setValue(this.plugin.settings.relatedLinks)
							.onChange(async (value) => {
								this.plugin.settings.relatedLinks = value;
								await this.plugin.saveSettings();
							})
					);
				},
			},
		];

		return [
			{ heading: "Knowledge base", rows: kbRows },
			{ heading: "AI provider", rows: providerRows },
			{ heading: "Advanced", collapsed: true, rows: advancedRows },
			{ heading: "Prompts (advanced)", collapsed: true, rows: promptRows },
			{ heading: "Capture", rows: captureRows },
			{ heading: "Debug", rows: debugRows },
			{ heading: "Link notes", rows: linkNoteRows },
			{ heading: "Table row", rows: tableRowRows },
		];
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return this.sections().map(({ heading, collapsed, rows }) =>
			collapsed
				? {
						type: "page",
						name: heading,
						items: rows,
						visible: () => rows.some((row) => isVisible(row.visible)),
					}
				: { type: "group", heading, items: rows }
		);
	}

	// Pre-1.13 fallback: Obsidian only calls this when getSettingDefinitions() is empty or missing.
	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		for (const { heading, collapsed, rows } of this.sections()) {
			const visibleRows = rows.filter((row) => isVisible(row.visible));
			if (collapsed && visibleRows.length === 0) continue;
			let parent = containerEl;
			if (collapsed) {
				parent = containerEl.createEl("details");
				parent.createEl("summary", { text: heading, cls: "setting-item-heading" });
			} else {
				new Setting(containerEl).setName(heading).setHeading();
			}
			for (const row of visibleRows) {
				const setting = new Setting(parent).setName(row.name);
				if (row.desc) setting.setDesc(row.desc);
				row.render(setting);
			}
		}
	}
}
