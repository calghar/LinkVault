import { afterEach, describe, expect, it, vi } from "vitest";
import type LinkVaultPluginType from "../src/main";
import { DEFAULT_SETTINGS } from "../src/settings";
import { readApiKey, writeApiKey } from "../src/secrets";
import { createFakeApp, type FakeApp } from "./fake-app";

type LinkVaultPlugin = LinkVaultPluginType;

// Explicit .ts: a stale gitignored src/main.js would otherwise shadow main.ts under vitest.
const MAIN_MODULE = "../src/main.ts";
const { default: PluginClass } = (await import(
	/* @vite-ignore */ MAIN_MODULE
)) as { default: typeof LinkVaultPluginType };

// The stub Plugin keeps data in memory and logs commands; real Plugin types hide both.
interface StubbedPlugin {
	data: Record<string, unknown> | null;
	commands: { id: string }[];
}

function build(data: Record<string, unknown> | null): {
	plugin: LinkVaultPlugin;
	app: FakeApp;
	stub: StubbedPlugin;
} {
	const app = createFakeApp({});
	const plugin = new PluginClass(app, {} as never);
	const stub = plugin as unknown as StubbedPlugin;
	stub.data = data;
	return { plugin, app, stub };
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("loadSettings", () => {
	it("missing key gets default", async () => {
		const { plugin } = build({ model: "custom-model" });
		await plugin.loadSettings();
		expect(plugin.settings.kbFolder).toBe(DEFAULT_SETTINGS.kbFolder);
		expect(plugin.settings.maxTokens).toBe(DEFAULT_SETTINGS.maxTokens);
	});

	it("no stored data loads all defaults", async () => {
		const { plugin } = build(null);
		await plugin.loadSettings();
		expect(plugin.settings).toEqual(DEFAULT_SETTINGS);
	});

	it("stored value wins", async () => {
		const { plugin } = build({ kbFolder: "Notes", maxTokens: 42 });
		await plugin.loadSettings();
		expect(plugin.settings.kbFolder).toBe("Notes");
		expect(plugin.settings.maxTokens).toBe(42);
	});

	it("unknown stored key is re-saved", async () => {
		const { plugin, stub } = build({ futureSetting: "keep-me" });
		await plugin.loadSettings();
		await plugin.saveSettings();
		expect(stub.data).toMatchObject({ futureSetting: "keep-me" });
	});
});

describe("migrateApiKey", () => {
	it("legacy plaintext apiKey moved to secret store and removed from saved data", async () => {
		const { plugin, app, stub } = build({ apiKey: "sk-legacy", model: "m" });
		const save = vi.spyOn(plugin, "saveData");
		await plugin.loadSettings();
		expect(readApiKey(app)).toBe("sk-legacy");
		expect(save).toHaveBeenCalledTimes(1);
		expect(stub.data).not.toHaveProperty("apiKey");
		expect(stub.data).toMatchObject({ model: "m" });
		expect(plugin.settings).not.toHaveProperty("apiKey");
	});

	it("existing stored secret wins and apiKey removed", async () => {
		const { plugin, app, stub } = build({ apiKey: "sk-legacy" });
		writeApiKey(app, "sk-stored");
		await plugin.loadSettings();
		expect(readApiKey(app)).toBe("sk-stored");
		expect(stub.data).not.toHaveProperty("apiKey");
	});

	it("secret store failure keeps apiKey and commands are registered", async () => {
		const { plugin, app, stub } = build({ apiKey: "sk-legacy" });
		vi.spyOn(app.secretStorage, "setSecret").mockImplementation(() => {
			throw new Error("store unavailable");
		});
		const log = vi.spyOn(globalThis.console, "error").mockImplementation(() => undefined);

		await plugin.onload();

		expect(log).toHaveBeenCalled();
		expect(stub.data).toHaveProperty("apiKey", "sk-legacy");
		expect(stub.commands.map((c) => c.id)).toEqual([
			"process-link-to-kb",
			"rebuild-kb-index",
			"process-inbox",
			"undo-last-filing",
			"open-random-unread-link",
			"mark-link-read",
			"build-link-digest",
			"keep-digest-story",
		]);
	});

	it("empty apiKey is ignored and left in data", async () => {
		const { plugin, app, stub } = build({ apiKey: "" });
		await plugin.loadSettings();
		expect(readApiKey(app)).toBeNull();
		expect(stub.data).toHaveProperty("apiKey", "");
	});
});
