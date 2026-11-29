import type { AskOptions, JsonSchema } from "./llm";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "./settings";

export type PromptKey =
	| "extractPrompt"
	| "fileMatchPrompt"
	| "sectionMatchPrompt"
	| "newNotePrompt";

// Code constants, never stored. They equal the standard defaults: no small-model prompt beat them in EX-1 to EX-3.
export const SMALL_PROMPTS: Partial<Record<PromptKey, string>> = {
	extractPrompt: DEFAULT_SETTINGS.extractPrompt,
	fileMatchPrompt: DEFAULT_SETTINGS.fileMatchPrompt,
};

// Pure: an edited stored prompt always wins, and settings are never written.
export function effectivePrompt(
	settings: LinkVaultSettings,
	key: PromptKey,
	small: Partial<Record<PromptKey, string>> = SMALL_PROMPTS
): string {
	const stored = settings[key];
	if (settings.modelProfile !== "small") return stored;
	return stored === DEFAULT_SETTINGS[key] ? (small[key] ?? stored) : stored;
}

// The standard extract prompt's kinds plus `video` and `other`; no maxLength, a hard cut lands mid-word.
const EXTRACT_KINDS = [
	"paper", "tool", "repo", "blog post", "video", "course",
	"job posting", "advisory", "report", "reference", "other",
];

const EXTRACT_SCHEMA: JsonSchema = {
	type: "object",
	properties: {
		title: { type: "string" },
		keypoints: { type: "string" },
		kind: { type: "string", enum: EXTRACT_KINDS },
		domain: { type: "string" },
	},
	required: ["title", "keypoints", "kind", "domain"],
};

const NEW_NOTE_SCHEMA: JsonSchema = {
	type: "object",
	properties: {
		name: { type: "string" },
		tags: { type: "array", items: { type: "string" } },
		description: { type: "string" },
		section: { type: "string" },
	},
	required: ["name", "tags", "description", "section"],
};

const STRUCTURED_SCHEMAS: Partial<Record<PromptKey, JsonSchema>> = {
	extractPrompt: EXTRACT_SCHEMA,
	newNotePrompt: NEW_NOTE_SCHEMA,
};

// Only the small profile asks for structured output, and only for steps that have a schema.
export function structuredOptions(
	settings: LinkVaultSettings,
	key: PromptKey
): AskOptions | undefined {
	const format = STRUCTURED_SCHEMAS[key];
	return settings.modelProfile === "small" && format ? { format } : undefined;
}
