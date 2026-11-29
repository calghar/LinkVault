import { DEFAULT_SETTINGS, type LinkVaultSettings } from "./settings";

export type PromptKey =
	| "extractPrompt"
	| "fileMatchPrompt"
	| "sectionMatchPrompt"
	| "newNotePrompt";

// Code constants, never stored. P1-01 placeholders equal the standard defaults until P1-02 and P1-08.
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
