import { describe, expect, it } from "vitest";
import { effectivePrompt, type PromptKey } from "../src/profile";
import {
	DEFAULT_SETTINGS,
	type LinkVaultSettings,
	type ModelProfile,
} from "../src/settings";

const SMALL_TEXT = "shipped small prompt";
const SMALL = { fileMatchPrompt: SMALL_TEXT };
const EDITED = "my own file match prompt";
const PROMPT_KEYS: PromptKey[] = [
	"extractPrompt",
	"fileMatchPrompt",
	"sectionMatchPrompt",
	"newNotePrompt",
];

const withProfile = (
	modelProfile: ModelProfile,
	over: Partial<LinkVaultSettings> = {}
): LinkVaultSettings => ({ ...DEFAULT_SETTINGS, modelProfile, ...over });

describe("effectivePrompt", () => {
	it("standard returns stored prompt", () => {
		const settings = withProfile("standard");
		const edited = withProfile("standard", { fileMatchPrompt: EDITED });
		expect(effectivePrompt(settings, "fileMatchPrompt", SMALL)).toBe(
			DEFAULT_SETTINGS.fileMatchPrompt
		);
		expect(effectivePrompt(edited, "fileMatchPrompt", SMALL)).toBe(EDITED);
	});

	it("small returns shipped prompt when stored equals default", () => {
		const settings = withProfile("small");
		expect(effectivePrompt(settings, "fileMatchPrompt", SMALL)).toBe(
			SMALL_TEXT
		);
		// P1-01 ships placeholders equal to the standard defaults, so replay flips nothing.
		for (const key of PROMPT_KEYS) {
			expect(effectivePrompt(settings, key)).toBe(DEFAULT_SETTINGS[key]);
		}
	});

	it("small keeps edited prompt", () => {
		const edited = withProfile("small", { fileMatchPrompt: EDITED });
		expect(effectivePrompt(edited, "fileMatchPrompt", SMALL)).toBe(EDITED);
		expect(effectivePrompt(withProfile("small"), "newNotePrompt", SMALL)).toBe(
			DEFAULT_SETTINGS.newNotePrompt
		);
	});

	it("resolver never mutates settings", () => {
		const settings = withProfile("small");
		const before = { ...settings };
		for (const key of PROMPT_KEYS) effectivePrompt(settings, key, SMALL);
		expect(settings).toEqual(before);
	});

	it("unknown profile value is standard", () => {
		const settings = withProfile("bogus" as ModelProfile);
		expect(effectivePrompt(settings, "fileMatchPrompt", SMALL)).toBe(
			DEFAULT_SETTINGS.fileMatchPrompt
		);
	});
});
