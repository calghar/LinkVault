import { describe, it, expect } from "vitest";
import {
	PROMPT,
	RETRY_ATTEMPTS,
	failWith,
	providerFor,
	rejection,
	replyWith,
	setupWire,
	wire,
} from "./provider-wire.helpers";

setupWire();

const ask = () => providerFor({ provider: "ollama" }).ask(PROMPT);
const testConnection = () =>
	providerFor({ provider: "ollama" }).testConnection();

describe("Ollama wire format", () => {
	it("ask", async () => {
		replyWith({ status: 200, json: { response: "ok" } });

		expect(await ask()).toBe("ok");
		expect(wire.calls).toStrictEqual([
			{
				url: "http://localhost:11434/api/generate",
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: '{"model":"test-model","prompt":"Classify this link.","stream":false,"options":{"temperature":0,"num_ctx":8192,"num_predict":300}}',
				throw: false,
			},
		]);
	});

	it("testConnection", async () => {
		expect(await testConnection()).toBe(true);
		expect(wire.calls).toStrictEqual([
			{
				url: "http://localhost:11434/api/tags",
				method: "GET",
				throw: false,
			},
		]);
	});

	it("ignores customBaseUrl and uses ollamaHost without trailing slash", async () => {
		replyWith({ status: 200, json: { response: "ok" } });
		await providerFor({
			provider: "ollama",
			customBaseUrl: "https://proxy.example.com/",
			ollamaHost: "http://192.168.1.5:11434/",
		}).ask(PROMPT);

		expect(wire.calls[0]?.url).toBe("http://192.168.1.5:11434/api/generate");
	});
});

describe("Ollama ask failures", () => {
	it("401 is auth_failed, not retried", async () => {
		replyWith({ status: 401, json: { error: "bad key" } });
		const err = await rejection(ask);

		expect(err.message).toBe(
			'Authentication failed (401): {"error":"bad key"}'
		);
		expect(err.code).toBe("auth_failed");
		expect(err.retryable).toBe(false);
		expect(wire.calls).toHaveLength(1);
	});

	it("429 is rate_limited and retried", async () => {
		replyWith({ status: 429, text: "slow down" });
		const err = await rejection(ask);

		expect(err.message).toBe("Rate limited. Please wait and try again.");
		expect(err.code).toBe("rate_limited");
		expect(err.retryable).toBe(true);
		expect(wire.calls).toHaveLength(RETRY_ATTEMPTS);
	});

	it("500 is server_error and retried", async () => {
		replyWith({ status: 500, text: "boom" });
		const err = await rejection(ask);

		expect(err.message).toBe('Server error (500): "boom"');
		expect(err.code).toBe("server_error");
		expect(err.retryable).toBe(true);
		expect(wire.calls).toHaveLength(RETRY_ATTEMPTS);
	});

	it("a network transport throw is network_error and retried", async () => {
		failWith("connect ECONNREFUSED 127.0.0.1");
		const err = await rejection(ask);

		expect(err.message).toBe("Network error: connect ECONNREFUSED 127.0.0.1");
		expect(err.code).toBe("network_error");
		expect(err.retryable).toBe(true);
		expect(wire.calls).toHaveLength(RETRY_ATTEMPTS);
	});

	it("any other transport throw is server_error, not retried", async () => {
		failWith("socket hang up");
		const err = await rejection(ask);

		expect(err.message).toBe("socket hang up");
		expect(err.code).toBe("server_error");
		expect(err.retryable).toBe(false);
		expect(wire.calls).toHaveLength(1);
	});

	it("a reply of the wrong shape is server_error, not retried", async () => {
		replyWith({ status: 200, json: { unexpected: true } });
		const err = await rejection(ask);

		expect(err.message).toBe("Unexpected Ollama response format.");
		expect(err.code).toBe("server_error");
		expect(err.retryable).toBe(false);
		expect(wire.calls).toHaveLength(1);
	});
});

describe("Ollama testConnection failures", () => {
	it("401 is auth_failed", async () => {
		replyWith({ status: 401, json: { error: "bad key" } });
		const err = await rejection(testConnection);

		expect(err.message).toBe(
			'Authentication failed (401): {"error":"bad key"}'
		);
		expect(err.code).toBe("auth_failed");
		expect(wire.calls).toHaveLength(1);
	});

	it("500 is thrown on the first attempt without retry", async () => {
		replyWith({ status: 500, text: "boom" });
		const err = await rejection(testConnection);

		expect(err.message).toBe('Server error (500): "boom"');
		expect(err.code).toBe("server_error");
		expect(wire.calls).toHaveLength(1);
	});

	it("a network transport throw is network_error without retry", async () => {
		failWith("net::ERR_INTERNET_DISCONNECTED");
		const err = await rejection(testConnection);

		expect(err.message).toBe("Network error: net::ERR_INTERNET_DISCONNECTED");
		expect(err.code).toBe("network_error");
		expect(wire.calls).toHaveLength(1);
	});
});

describe("Ollama API key", () => {
	it("needs no key", async () => {
		wire.key = null;
		replyWith({ status: 200, json: { response: "ok" } });

		expect(await ask()).toBe("ok");
		expect(await testConnection()).toBe(true);
		expect(wire.calls).toHaveLength(2);
	});
});
