import { describe, expect, it } from "vitest";
import { needsMobileHostHint } from "../src/mobile-hint";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";

const withHost = (overrides: Partial<LinkVaultSettings>): LinkVaultSettings => ({
	...DEFAULT_SETTINGS,
	...overrides,
});

describe("needsMobileHostHint", () => {
	it("localhost host on mobile shows hint", () => {
		expect(needsMobileHostHint(withHost({ provider: "ollama" }), true)).toBe(true);
		expect(
			needsMobileHostHint(
				withHost({ provider: "ollama", ollamaHost: "http://127.0.0.1:11434" }),
				true
			)
		).toBe(true);
		expect(
			needsMobileHostHint(
				withHost({ provider: "openai-compatible", openaiCompatBaseUrl: "localhost:1234/v1" }),
				true
			)
		).toBe(true);
	});

	it("LAN host shows none", () => {
		expect(
			needsMobileHostHint(
				withHost({ provider: "ollama", ollamaHost: "http://192.168.1.20:11434" }),
				true
			)
		).toBe(false);
		expect(
			needsMobileHostHint(
				withHost({
					provider: "openai-compatible",
					openaiCompatBaseUrl: "http://mac.local:1234/v1",
				}),
				true
			)
		).toBe(false);
	});

	it("desktop shows none", () => {
		expect(needsMobileHostHint(withHost({ provider: "ollama" }), false)).toBe(false);
	});

	it("other providers and unparsable hosts show none", () => {
		expect(needsMobileHostHint(withHost({ provider: "anthropic" }), true)).toBe(false);
		expect(needsMobileHostHint(withHost({ provider: "ollama", ollamaHost: "http://" }), true)).toBe(
			false
		);
	});
});
