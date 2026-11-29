import { afterEach, describe, expect, it, vi } from "vitest";
import {
	PROMPT,
	providerFor,
	replyWith,
	setupWire,
	wire,
} from "./provider-wire.helpers";
import { LLMError, type LLMProvider } from "../src/llm";
import type LinkVaultPluginType from "../src/main";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";
import { createFakeApp } from "./fake-app";

const HUNG_SECONDS = 5;
const MS_PER_SECOND = 1000;

// Explicit .ts: a stale gitignored src/main.js would otherwise shadow main.ts under vitest.
const MAIN_MODULE = "../src/main.ts";
const { default: PluginClass } = (await import(
	/* @vite-ignore */ MAIN_MODULE
)) as { default: typeof LinkVaultPluginType };

setupWire();

const timers = { set: [] as number[], cleared: 0 };

// The shared helper's activeWindow has no clearTimeout, which the timeout path calls.
function stubActiveWindow(): void {
	timers.set = [];
	timers.cleared = 0;
	vi.stubGlobal("activeWindow", {
		setTimeout: (fn: () => void, ms: number) => {
			timers.set.push(ms);
			return globalThis.setTimeout(fn, ms);
		},
		clearTimeout: (id: number) => {
			timers.cleared += 1;
			globalThis.clearTimeout(id);
		},
	});
}

function hang(): void {
	wire.reply = () => new Promise(() => undefined);
}

async function failureOf(start: () => Promise<unknown>): Promise<LLMError> {
	const settled = start().then(
		() => null,
		(err: unknown) => err
	);
	await vi.advanceTimersByTimeAsync(HUNG_SECONDS * MS_PER_SECOND);
	const err = await settled;
	expect(err).toBeInstanceOf(LLMError);
	return err as LLMError;
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("request timeout", () => {
	it("timeout rejects with network_error and is not retried", async () => {
		stubActiveWindow();
		hang();
		const provider = providerFor({
			provider: "ollama",
			requestTimeoutSeconds: HUNG_SECONDS,
		});

		const err = await failureOf(() => provider.ask(PROMPT));

		expect(err.code).toBe("network_error");
		expect(err.retryable).toBe(false);
		expect(wire.calls).toHaveLength(1);
		expect(timers.set).toEqual([HUNG_SECONDS * MS_PER_SECOND]);
	});

	it("clears the timer when the request settles in time", async () => {
		stubActiveWindow();
		replyWith({ status: 200, json: { response: "ok" } });

		await providerFor({
			provider: "ollama",
			requestTimeoutSeconds: HUNG_SECONDS,
		}).ask(PROMPT);

		expect(timers.cleared).toBe(1);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("zero timeout sets no timer", async () => {
		stubActiveWindow();
		replyWith({ status: 200, json: { response: "ok" } });

		await providerFor({ provider: "ollama", requestTimeoutSeconds: 0 }).ask(PROMPT);

		expect(timers.set).toEqual([]);
		expect(timers.cleared).toBe(0);
	});

	it("invalid timeout values are ignored", async () => {
		stubActiveWindow();
		replyWith({ status: 200, json: { response: "ok" } });
		const invalid = [-1, Number.NaN, Number.POSITIVE_INFINITY, "5", undefined];

		for (const requestTimeoutSeconds of invalid) {
			await providerFor({
				provider: "ollama",
				requestTimeoutSeconds: requestTimeoutSeconds as number,
			}).ask(PROMPT);
		}

		expect(wire.calls).toHaveLength(invalid.length);
		expect(timers.set).toEqual([]);
	});

	it("fractions are allowed", async () => {
		stubActiveWindow();
		hang();
		const provider = providerFor({ provider: "ollama", requestTimeoutSeconds: 0.5 });

		await failureOf(() => provider.ask(PROMPT));

		expect(timers.set).toEqual([0.5 * MS_PER_SECOND]);
	});

	it("timeout applies to every provider", async () => {
		const providers: Partial<LinkVaultSettings>[] = [
			{ provider: "anthropic" },
			{ provider: "ollama" },
			{ provider: "openrouter" },
			{ provider: "openai-compatible" },
		];
		for (const overrides of providers) {
			stubActiveWindow();
			hang();
			wire.calls = [];
			const provider: LLMProvider = providerFor({
				...overrides,
				requestTimeoutSeconds: HUNG_SECONDS,
			});

			const asked = await failureOf(() => provider.ask(PROMPT));
			const tested = await failureOf(() => provider.testConnection());

			expect(asked.code, `${overrides.provider} ask`).toBe("network_error");
			expect(tested.code, `${overrides.provider} test`).toBe("network_error");
			expect(wire.calls, `${overrides.provider} calls`).toHaveLength(2);
		}
	});
});

describe("request timeout default", () => {
	it("a 1.2.0 data.json loads with timeout 0", async () => {
		const plugin = new PluginClass(createFakeApp({}), {} as never);
		(plugin as unknown as { data: unknown }).data = { model: "custom-model", maxTokens: 250 };

		await plugin.loadSettings();

		expect(DEFAULT_SETTINGS.requestTimeoutSeconds).toBe(0);
		expect(plugin.settings.requestTimeoutSeconds).toBe(0);
	});
});
