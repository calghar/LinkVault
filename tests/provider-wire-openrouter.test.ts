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

const ok = { choices: [{ message: { content: "ok" } }] };
const ask = () => providerFor({ provider: "openrouter" }).ask(PROMPT);
const testConnection = () =>
	providerFor({ provider: "openrouter" }).testConnection();

describe("OpenRouter wire format", () => {
	it("ask", async () => {
		replyWith({ status: 200, json: ok });

		expect(await ask()).toBe("ok");
		expect(wire.calls).toStrictEqual([
			{
				url: "https://openrouter.ai/api/v1/chat/completions",
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: "Bearer test-key-123",
				},
				body: '{"model":"test-model","max_tokens":300,"messages":[{"role":"user","content":"Classify this link."}]}',
				throw: false,
			},
		]);
	});

	it("testConnection", async () => {
		expect(await testConnection()).toBe(true);
		expect(wire.calls).toStrictEqual([
			{
				url: "https://openrouter.ai/api/v1/chat/completions",
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: "Bearer test-key-123",
				},
				body: '{"model":"test-model","max_tokens":1,"messages":[{"role":"user","content":"Hi"}]}',
				throw: false,
			},
		]);
	});

	it("customBaseUrl drops trailing slashes", async () => {
		replyWith({ status: 200, json: ok });
		await providerFor({
			provider: "openrouter",
			customBaseUrl: "https://proxy.example.com/v1/",
		}).ask(PROMPT);

		expect(wire.calls[0]?.url).toBe(
			"https://proxy.example.com/v1/chat/completions"
		);
	});
});

describe("OpenRouter ask failures", () => {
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

		expect(err.message).toBe("Unexpected OpenRouter response format.");
		expect(err.code).toBe("server_error");
		expect(err.retryable).toBe(false);
		expect(wire.calls).toHaveLength(1);
	});
});

describe("OpenRouter testConnection failures", () => {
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

describe("OpenRouter missing API key", () => {
	it("ask and testConnection throw auth_failed without a request", async () => {
		wire.key = null;

		for (const start of [ask, testConnection]) {
			const err = await rejection(start);
			expect(err.message).toBe("OpenRouter API key is not configured.");
			expect(err.code).toBe("auth_failed");
		}
		expect(wire.calls).toHaveLength(0);
	});

	it("an empty stored key counts as missing", async () => {
		wire.key = "";
		const err = await rejection(ask);

		expect(err.message).toBe("OpenRouter API key is not configured.");
		expect(err.code).toBe("auth_failed");
	});
});
