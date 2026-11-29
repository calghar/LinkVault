import { describe, it, expect } from "vitest";
import { createProvider, LLMError } from "../src/llm";
import { DEFAULT_MODELS, DEFAULT_SETTINGS } from "../src/settings";
import type { LinkVaultSettings } from "../src/settings";
import {
	PROMPT,
	providerFor,
	rejection,
	replyWith,
	setupWire,
	wire,
} from "./provider-wire.helpers";

setupWire();

const COMPAT_ID = "linkvault-openai-compat-key";
const CLOUD_ID = "linkvault-api-key";
const BASE = "http://localhost:1234/v1";
const MESSAGES = '"messages":[{"role":"user","content":"Classify this link."}]';
const ok = { choices: [{ message: { content: "ok" } }] };

// A secret store keyed by id, recording every id read.
function compatProvider(
	secrets: Record<string, string>,
	overrides: Partial<LinkVaultSettings> = {}
) {
	const reads: string[] = [];
	const app = {
		secretStorage: {
			getSecret: (id: string): string | null => {
				reads.push(id);
				return secrets[id] ?? null;
			},
			setSecret: (): void => undefined,
		},
	} as unknown as import("obsidian").App;
	const provider = createProvider(app, {
		...DEFAULT_SETTINGS,
		provider: "openai-compatible",
		model: "test-model",
		...overrides,
	});
	return { provider, reads };
}

function call(headers: Record<string, string>, body: string, url = `${BASE}/chat/completions`) {
	return { url, method: "POST", headers, body, throw: false };
}

const JSON_HEADER = { "Content-Type": "application/json" };

describe("OpenAI-compatible wire format", () => {
	it("openai-compatible ask sends wrapper-free body with temperature 0", async () => {
		replyWith({ status: 200, json: ok });
		const { provider } = compatProvider({});

		expect(await provider.ask(PROMPT)).toBe("ok");
		expect(wire.calls).toStrictEqual([
			call(
				JSON_HEADER,
				`{"model":"test-model","max_tokens":300,"temperature":0,${MESSAGES}}`
			),
		]);
	});

	it("omits model when empty", async () => {
		replyWith({ status: 200, json: ok });
		await compatProvider({}, { model: "" }).provider.ask(PROMPT);

		expect(wire.calls).toStrictEqual([
			call(JSON_HEADER, `{"max_tokens":300,"temperature":0,${MESSAGES}}`),
		]);
	});

	it("omits Authorization when key unset", async () => {
		replyWith({ status: 200, json: ok });
		await compatProvider({ [COMPAT_ID]: "" }).provider.ask(PROMPT);

		expect(wire.calls).toHaveLength(1);
		expect(wire.calls[0]?.headers).toStrictEqual(JSON_HEADER);
	});

	it("sends Bearer from linkvault-openai-compat-key", async () => {
		replyWith({ status: 200, json: ok });
		await compatProvider({ [COMPAT_ID]: "lan-key" }).provider.ask(PROMPT);

		expect(wire.calls).toStrictEqual([
			call(
				{ ...JSON_HEADER, Authorization: "Bearer lan-key" },
				`{"model":"test-model","max_tokens":300,"temperature":0,${MESSAGES}}`
			),
		]);
	});

	it("never reads linkvault-api-key", async () => {
		replyWith({ status: 200, json: ok });
		const { provider, reads } = compatProvider({ [CLOUD_ID]: "cloud-key" });
		await provider.ask(PROMPT);
		await provider.testConnection();

		expect(reads.length).toBeGreaterThan(0);
		expect(reads).not.toContain(CLOUD_ID);
		for (const sent of wire.calls) {
			expect(sent.headers).toStrictEqual(JSON_HEADER);
		}
	});

	it("strips trailing slash", async () => {
		replyWith({ status: 200, json: ok });
		await compatProvider(
			{},
			{ openaiCompatBaseUrl: "http://192.168.1.5:8080/v1//" }
		).provider.ask(PROMPT);

		expect(wire.calls).toStrictEqual([
			call(
				JSON_HEADER,
				`{"model":"test-model","max_tokens":300,"temperature":0,${MESSAGES}}`,
				"http://192.168.1.5:8080/v1/chat/completions"
			),
		]);
	});

	it("rejects missing choices", async () => {
		replyWith({ status: 200, json: {} });
		const { provider } = compatProvider({});
		const err = await rejection(() => provider.ask(PROMPT));

		expect(err.code).toBe("server_error");
		expect(err.message).toBe("Unexpected OpenAI-compatible response format.");
		expect(wire.calls).toStrictEqual([
			call(
				JSON_HEADER,
				`{"model":"test-model","max_tokens":300,"temperature":0,${MESSAGES}}`
			),
		]);
	});

	it("testConnection sends a 1-token chat call", async () => {
		const { provider } = compatProvider({});

		expect(await provider.testConnection()).toBe(true);
		expect(wire.calls).toStrictEqual([
			{ url: `${BASE}/models`, method: "GET", headers: JSON_HEADER, throw: false },
			call(
				JSON_HEADER,
				'{"model":"test-model","max_tokens":1,"messages":[{"role":"user","content":"Hi"}]}'
			),
		]);
	});
});

describe("existing providers", () => {
	it("anthropic and openrouter bodies unchanged", async () => {
		replyWith({
			status: 200,
			json: { content: [{ text: "ok" }], ...ok },
		});
		await providerFor({ provider: "anthropic" }).ask(PROMPT);
		await providerFor({ provider: "openrouter" }).ask(PROMPT);

		expect(wire.calls).toStrictEqual([
			call(
				{
					...JSON_HEADER,
					"x-api-key": "test-key-123",
					"anthropic-version": "2023-06-01",
				},
				`{"model":"test-model","max_tokens":300,${MESSAGES}}`,
				"https://api.anthropic.com/v1/messages"
			),
			call(
				{ ...JSON_HEADER, Authorization: "Bearer test-key-123" },
				`{"model":"test-model","max_tokens":300,${MESSAGES}}`,
				"https://openrouter.ai/api/v1/chat/completions"
			),
		]);
	});

	it("resolveApiKey throws auth_failed when unset", async () => {
		wire.key = null;
		for (const [provider, name] of [
			["anthropic", "Anthropic"],
			["openrouter", "OpenRouter"],
		] as const) {
			const err = await providerFor({ provider })
				.ask(PROMPT)
				.catch((e: unknown) => e);

			expect(err).toBeInstanceOf(LLMError);
			expect((err as LLMError).code).toBe("auth_failed");
			expect((err as LLMError).message).toBe(`${name} API key is not configured.`);
		}
		expect(wire.calls).toHaveLength(0);
	});

	it("keeps the 1.2.0 provider defaults", () => {
		expect(DEFAULT_SETTINGS.provider).toBe("anthropic");
		expect(DEFAULT_SETTINGS.model).toBe(DEFAULT_MODELS.anthropic);
		expect(DEFAULT_SETTINGS.customBaseUrl).toBe("");
		expect(DEFAULT_SETTINGS.maxTokens).toBe(300);
		expect(DEFAULT_MODELS["openai-compatible"]).toBe("");
		expect(DEFAULT_SETTINGS.openaiCompatBaseUrl).toBe(BASE);
	});
});
