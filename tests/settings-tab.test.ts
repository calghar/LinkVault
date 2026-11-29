import { describe, expect, it, vi } from "vitest";
import type { SettingDefinitionItem, SettingDefinitionRender } from "obsidian";
import type LinkVaultPlugin from "../src/main";
import {
	DEFAULT_SETTINGS,
	LinkVaultSettingTab,
	type LLMProviderType,
} from "../src/settings";
// By path, not "obsidian": vitest aliases that name to this same file, tsc does not.
import { App, FakeEl, Setting } from "./obsidian.stub";

const PROVIDERS: LLMProviderType[] = ["anthropic", "ollama", "openrouter", "openai-compatible"];

function makeTab(provider: LLMProviderType) {
	const plugin = {
		settings: { ...DEFAULT_SETTINGS, provider },
		saveSettings: vi.fn(() => Promise.resolve()),
	};
	const tab = new LinkVaultSettingTab(new App() as never, plugin as unknown as LinkVaultPlugin);
	return { tab, plugin };
}

const isVisible = (visible: boolean | (() => boolean) | undefined): boolean =>
	typeof visible === "function" ? visible() : (visible ?? true);

// Every row definition under groups and pages; `onlyVisible` drops hidden rows and containers.
function rows(items: SettingDefinitionItem[], onlyVisible: boolean): SettingDefinitionRender[] {
	return items.flatMap((item) => {
		if (onlyVisible && !isVisible(item.visible)) return [];
		if ("type" in item) return rows((item.items ?? []) as SettingDefinitionItem[], onlyVisible);
		return [item as SettingDefinitionRender];
	});
}

const visibleNames = (provider: LLMProviderType): string[] =>
	rows(makeTab(provider).tab.getSettingDefinitions(), true).map((row) => row.name);

function rowNamed(tab: LinkVaultSettingTab, name: string): SettingDefinitionRender {
	const row = rows(tab.getSettingDefinitions(), false).find((r) => r.name === name);
	if (!row) throw new Error(`no row named ${name}`);
	return row;
}

// Renders one row into a stub Setting and returns it.
function renderRow(tab: LinkVaultSettingTab, name: string): Setting {
	const setting = new Setting(new FakeEl());
	rowNamed(tab, name).render(setting as never, undefined as never);
	return setting;
}

describe("getSettingDefinitions", () => {
	it("returns groups and pages whose rows all have a name", () => {
		const defs = makeTab("anthropic").tab.getSettingDefinitions();
		expect(defs.length).toBeGreaterThan(0);
		for (const item of defs) expect("type" in item).toBe(true);
		const all = rows(defs, false);
		expect(all.length).toBeGreaterThan(0);
		for (const row of all) expect(row.name.length).toBeGreaterThan(0);
	});

	// "Custom base URL" names both the OpenRouter row and the Advanced row; they never show together.
	it.each(PROVIDERS)("lists unique names among the rows visible for %s", (provider) => {
		const names = visibleNames(provider);
		expect(new Set(names).size).toBe(names.length);
	});
});

describe("row visibility", () => {
	it("ollama shows the host row and hides the API key", () => {
		const names = visibleNames("ollama");
		expect(names).toContain("Ollama host");
		expect(names).not.toContain("API key");
		expect(names).not.toContain("API key (optional)");
	});

	it("anthropic shows the API key and hides the host row", () => {
		const names = visibleNames("anthropic");
		expect(names).toContain("API key");
		expect(names).not.toContain("Ollama host");
	});

	it("openai-compatible shows the server preset and an optional key", () => {
		const names = visibleNames("openai-compatible");
		expect(names).toContain("Server preset");
		expect(names).toContain("Base URL");
		expect(names).toContain("API key (optional)");
	});

	it("openrouter shows its base URL and the other providers do not", () => {
		const base = (provider: LLMProviderType) =>
			rows(makeTab(provider).tab.getSettingDefinitions(), true).filter(
				(row) => row.name === "Custom base URL"
			).length;
		expect(base("openrouter")).toBe(1);
		expect(base("anthropic")).toBe(1);
		expect(base("openai-compatible")).toBe(0);
	});
});

describe("fallback display()", () => {
	it.each(PROVIDERS)("renders the rows the definitions show for %s", (provider) => {
		const { tab } = makeTab(provider);
		tab.display();
		const rendered = (tab.containerEl as unknown as FakeEl).rows;
		const names = rendered.filter((s) => !s.heading).map((s) => s.name);
		expect(names).toEqual(visibleNames(provider));
		const headings = rendered.filter((s) => s.heading).map((s) => s.name);
		expect(headings).toEqual(
			expect.arrayContaining(["Knowledge base", "AI provider", "Capture", "Debug", "Link notes", "Table row"])
		);
	});
});

describe("request timeout row", () => {
	it("keeps the stored value on negative and non-numeric input and stores a valid number", async () => {
		const { tab, plugin } = makeTab("anthropic");
		const { onChangeHandler } = renderRow(tab, "Request timeout (seconds)").component;
		for (const bad of ["-1", "abc", "", "  "]) {
			await onChangeHandler(bad as never);
			expect(plugin.settings.requestTimeoutSeconds).toBe(0);
		}
		expect(plugin.saveSettings).not.toHaveBeenCalled();
		await onChangeHandler("45" as never);
		expect(plugin.settings.requestTimeoutSeconds).toBe(45);
		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
	});
});

describe("rerender", () => {
	it("calls update() when it exists", async () => {
		const { tab, plugin } = makeTab("anthropic");
		const update = vi.fn();
		const display = vi.spyOn(tab, "display");
		Object.assign(tab, { update });
		await renderRow(tab, "Provider").component.onChangeHandler("ollama" as never);
		expect(plugin.settings.provider).toBe("ollama");
		expect(update).toHaveBeenCalledTimes(1);
		expect(display).not.toHaveBeenCalled();
	});

	it("falls back to display() when update() is missing", async () => {
		const { tab } = makeTab("anthropic");
		const display = vi.spyOn(tab, "display");
		await renderRow(tab, "Provider").component.onChangeHandler("ollama" as never);
		expect(display).toHaveBeenCalledTimes(1);
	});
});
