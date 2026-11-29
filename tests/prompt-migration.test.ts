import { describe, it, expect } from "vitest";
import {
	migratePrompts,
	SUPERSEDED_EXTRACT_PROMPTS,
	SUPERSEDED_FILE_MATCH_PROMPTS,
	SUPERSEDED_NEW_NOTE_PROMPTS,
	SUPERSEDED_SECTION_MATCH_PROMPTS,
} from "../src/prompt-migration";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";

type PromptKey =
	| "extractPrompt"
	| "fileMatchPrompt"
	| "sectionMatchPrompt"
	| "newNotePrompt";

const LISTS: Record<PromptKey, string[]> = {
	extractPrompt: SUPERSEDED_EXTRACT_PROMPTS,
	fileMatchPrompt: SUPERSEDED_FILE_MATCH_PROMPTS,
	sectionMatchPrompt: SUPERSEDED_SECTION_MATCH_PROMPTS,
	newNotePrompt: SUPERSEDED_NEW_NOTE_PROMPTS,
};

const PROMPT_KEYS = Object.keys(LISTS) as PromptKey[];

function freshSettings(): LinkVaultSettings {
	return { ...DEFAULT_SETTINGS };
}

describe("migratePrompts", () => {
	it("every superseded entry migrates", () => {
		for (const key of PROMPT_KEYS) {
			for (const old of LISTS[key]) {
				const settings = { ...freshSettings(), [key]: old };
				expect(migratePrompts(settings), key).toBe(true);
				expect(settings[key], key).toBe(DEFAULT_SETTINGS[key]);
			}
		}
	});

	it("custom prompt untouched and returns false", () => {
		for (const key of PROMPT_KEYS) {
			const custom = `my own ${key} {{title}}`;
			const settings = { ...freshSettings(), [key]: custom };
			expect(migratePrompts(settings), key).toBe(false);
			expect(settings[key], key).toBe(custom);
		}
	});

	it("no default appears in its own superseded list", () => {
		for (const key of PROMPT_KEYS) {
			expect(LISTS[key], key).not.toContain(DEFAULT_SETTINGS[key]);
		}
	});

	it("returns true only when something changed", () => {
		expect(migratePrompts(freshSettings())).toBe(false);

		const stale = SUPERSEDED_EXTRACT_PROMPTS[0];
		const settings = { ...freshSettings(), extractPrompt: stale };
		expect(migratePrompts(settings)).toBe(true);
		expect(migratePrompts(settings)).toBe(false);
	});

	it("newNotePrompt list is empty, so a custom value is never replaced", () => {
		expect(SUPERSEDED_NEW_NOTE_PROMPTS).toEqual([]);
		const settings = { ...freshSettings(), newNotePrompt: "" };
		expect(migratePrompts(settings)).toBe(false);
		expect(settings.newNotePrompt).toBe("");
	});
});
