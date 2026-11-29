import { describe, expect, it } from "vitest";
import type LinkVaultPluginType from "../src/main";
import {
	applyPreset,
	applyProviderSwitch,
	DEFAULT_MODELS,
	DEFAULT_SETTINGS,
	OPENAI_COMPAT_PRESETS,
	type LinkVaultSettings,
} from "../src/settings";
import { createFakeApp } from "./fake-app";

// Explicit .ts: a stale gitignored src/main.js would otherwise shadow main.ts under vitest.
const MAIN_MODULE = "../src/main.ts";
const { default: PluginClass } = (await import(
	/* @vite-ignore */ MAIN_MODULE
)) as { default: typeof LinkVaultPluginType };

// Every key a 1.2.0 data.json can hold, with non-default values.
const DATA_1_2_0 = {
	kbFolder: "Notes",
	kbIndexExclusions: "Skip",
	indexFile: "Home",
	inboxFolder: "Clips",
	headerMarker: "| T | L | K |",
	afterProcessing: "keep",
	provider: "ollama",
	model: "granite4.1:3b-q4_K_M",
	ollamaHost: "http://10.0.0.5:11434",
	ollamaNumCtx: 4096,
	customBaseUrl: "https://proxy.example/v1",
	maxTokens: 500,
	extractPrompt: "e",
	fileMatchPrompt: "f",
	sectionMatchPrompt: "s",
	newNotePrompt: "n",
	contentTruncateChars: 1000,
	debugMode: true,
};

const switched: LinkVaultSettings = {
	...DEFAULT_SETTINGS,
	provider: "openai-compatible",
	model: "qwen",
	customBaseUrl: "https://x.example",
	routingModel: "small",
	openaiCompatBaseUrl: "http://lan:9000/v1",
	openaiCompatPreset: "custom",
};

describe("applyPreset", () => {
	it("preset sets base URL only", () => {
		const next = applyPreset(switched, "mlx");
		expect(next).toEqual({
			...switched,
			openaiCompatPreset: "mlx",
			openaiCompatBaseUrl: "http://localhost:8080/v1",
		});
	});

	it("custom preset keeps the stored URL", () => {
		const next = applyPreset(switched, "custom");
		expect(next.openaiCompatBaseUrl).toBe(switched.openaiCompatBaseUrl);
	});

	it("default preset URL equals the default base URL", () => {
		const { openaiCompatPreset, openaiCompatBaseUrl } = DEFAULT_SETTINGS;
		expect(OPENAI_COMPAT_PRESETS[openaiCompatPreset].baseUrl).toBe(openaiCompatBaseUrl);
	});
});

describe("applyProviderSwitch", () => {
	it("provider switch resets model, customBaseUrl, routingModel and keeps openaiCompat keys", () => {
		const next = applyProviderSwitch(switched, "openrouter");
		expect(next).toEqual({
			...switched,
			provider: "openrouter",
			model: DEFAULT_MODELS.openrouter,
			customBaseUrl: "",
			routingModel: "",
		});
		expect(next.openaiCompatBaseUrl).toBe("http://lan:9000/v1");
		expect(next.openaiCompatPreset).toBe("custom");
	});
});

describe("loadSettings", () => {
	it("loadSettings on 1.2.0 data.json yields new defaults", async () => {
		const plugin = new PluginClass(createFakeApp({}), {} as never);
		(plugin as unknown as { data: unknown }).data = { ...DATA_1_2_0 };
		await plugin.loadSettings();
		expect(plugin.settings).toMatchObject(DATA_1_2_0);
		expect(plugin.settings.openaiCompatBaseUrl).toBe(DEFAULT_SETTINGS.openaiCompatBaseUrl);
		expect(plugin.settings.openaiCompatPreset).toBe("lmstudio");
		expect(plugin.settings.routingModel).toBe("");
	});
});
