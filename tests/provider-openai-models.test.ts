import { beforeEach, describe, expect, it } from "vitest";
import {
	providerFor,
	rejection,
	setupWire,
	wire,
} from "./provider-wire.helpers";
import { OpenAICompatibleProvider } from "../src/llm";
import type { RequestResponse } from "./obsidian.stub";

setupWire();

const BASE = "http://localhost:1234/v1";
const HEADERS = { "Content-Type": "application/json" };
const CHAT_OK = { status: 200, json: { choices: [{ message: { content: "ok" } }] } };
const listing = (...ids: string[]): RequestResponse => ({
	status: 200,
	json: { data: ids.map((id) => ({ id })) },
});

// Answers GET /models with `models`, every other call with a chat reply.
function serve(models: RequestResponse) {
	wire.reply = () =>
		Promise.resolve(wire.calls.at(-1)?.method === "GET" ? models : CHAT_OK);
}

const generic = (model: string) =>
	providerFor({ provider: "openai-compatible", model }) as OpenAICompatibleProvider;

const chatBody = (model?: string) =>
	`{${model ? `"model":"${model}",` : ""}"max_tokens":1,"messages":[{"role":"user","content":"Hi"}]}`;

beforeEach(() => {
	wire.key = null;
});

describe("OpenAI-compatible Test Connection", () => {
	it("models check fails naming missing model and <=10 ids", async () => {
		const ids = Array.from({ length: 12 }, (_, i) => `m${i + 1}`);
		serve(listing(...ids));
		const err = await rejection(() => generic("typo").testConnection());

		expect(err.code).toBe("model_not_found");
		expect(err.message).toBe(
			`Model "typo" not found on the server. Available: ${ids.slice(0, 10).join(", ")}.`
		);
		expect(wire.calls).toStrictEqual([
			{ url: `${BASE}/models`, method: "GET", headers: HEADERS, throw: false },
		]);
	});

	it("passes when the model is listed, then probes it", async () => {
		serve(listing("a", "b"));
		const provider = generic("b");

		expect(await provider.testConnection()).toBe(true);
		expect(provider.testedModel).toBe("b");
		expect(wire.calls.map((c) => c.method)).toStrictEqual(["GET", "POST"]);
		expect(wire.calls[1]?.body).toBe(chatBody("b"));
	});

	it("empty model with one server model succeeds naming it", async () => {
		serve(listing("only-model"));
		const provider = generic("");

		expect(await provider.testConnection()).toBe(true);
		expect(provider.testedModel).toBe("only-model");
		expect(wire.calls[1]?.body).toBe(chatBody("only-model"));
	});

	it("empty model with many fails", async () => {
		serve(listing("a", "b"));
		const err = await rejection(() => generic("").testConnection());

		expect(err.code).toBe("model_not_found");
		expect(err.message).toBe("Model is empty and the server lists 2 models (a, b). Set a model.");
		expect(wire.calls).toHaveLength(1);
	});

	it("404 on /models falls back to chat", async () => {
		serve({ status: 404, text: "not found" });
		const provider = generic("any");

		expect(await provider.testConnection()).toBe(true);
		expect(provider.testedModel).toBe("any");
		expect(wire.calls.map((c) => c.method)).toStrictEqual(["GET", "POST"]);
		expect(wire.calls[1]?.body).toBe(chatBody("any"));
	});

	it("other /models errors fail the test", async () => {
		serve({ status: 401, text: "no" });
		const err = await rejection(() => generic("any").testConnection());

		expect(err.code).toBe("auth_failed");
		expect(wire.calls).toHaveLength(1);
	});
});

describe("other providers keep their Test Connection request", () => {
	it("send one request each and never GET /models", async () => {
		wire.key = "test-key-123";
		for (const provider of ["anthropic", "ollama", "openrouter"] as const) {
			wire.calls = [];
			await providerFor({ provider }).testConnection();

			expect(wire.calls).toHaveLength(1);
			expect(wire.calls[0]?.url).not.toContain("/models");
		}
	});
});
