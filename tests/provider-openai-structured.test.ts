import { beforeEach, describe, expect, it } from "vitest";
import {
	PROMPT,
	providerFor,
	rejection,
	replyWith,
	setupWire,
	wire,
} from "./provider-wire.helpers";

setupWire();

const SCHEMA = { type: "object", properties: { name: { type: "string" } } };
const OK = { status: 200, json: { choices: [{ message: { content: "ok" } }] } };
const MESSAGES = '"messages":[{"role":"user","content":"Classify this link."}]';
const WRAPPED =
	'"response_format":{"type":"json_schema","json_schema":{"name":"linkvault_reply","schema":{"type":"object","properties":{"name":{"type":"string"}}}}}';
const PLAIN_BODY = `{"model":"test-model","max_tokens":300,"temperature":0,${MESSAGES}}`;

beforeEach(() => {
	wire.key = null;
	replyWith(OK);
});

const generic = (preset?: "mlx") =>
	providerFor({
		provider: "openai-compatible",
		...(preset && { openaiCompatPreset: preset }),
	});

describe("OpenAI-compatible structured output", () => {
	it("json step sends json_schema wrapper", async () => {
		expect(await generic().ask(PROMPT, { format: SCHEMA })).toBe("ok");
		expect(wire.calls).toStrictEqual([
			{
				url: "http://localhost:1234/v1/chat/completions",
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: `{"model":"test-model","max_tokens":300,"temperature":0,${WRAPPED},${MESSAGES}}`,
				throw: false,
			},
		]);
	});

	it("match step sends no response_format", async () => {
		await generic().ask(PROMPT);
		await generic().ask(PROMPT, {});

		expect(wire.calls.map((call) => call.body)).toStrictEqual([PLAIN_BODY, PLAIN_BODY]);
	});

	it("mlx preset never sends response_format", async () => {
		await generic("mlx").ask(PROMPT, { format: SCHEMA });

		expect(wire.calls.map((call) => call.body)).toStrictEqual([PLAIN_BODY]);
	});

	it("4xx retries once without response_format", async () => {
		for (const status of [400, 404]) {
			wire.calls = [];
			wire.reply = () =>
				Promise.resolve(
					wire.calls.length === 1 ? { status, json: { error: "bad" } } : OK
				);

			expect(await generic().ask(PROMPT, { format: SCHEMA })).toBe("ok");
			expect(wire.calls.map((call) => call.body)).toStrictEqual([
				`{"model":"test-model","max_tokens":300,"temperature":0,${WRAPPED},${MESSAGES}}`,
				PLAIN_BODY,
			]);
		}
	});

	it("a second 4xx is thrown, not retried again", async () => {
		replyWith({ status: 400, json: { error: "bad" } });
		const err = await rejection(() => generic().ask(PROMPT, { format: SCHEMA }));

		expect(err.status).toBe(400);
		expect(wire.calls).toHaveLength(2);
	});

	it("5xx is not resent without response_format", async () => {
		replyWith({ status: 500, text: "boom" });
		const err = await rejection(() => generic().ask(PROMPT, { format: SCHEMA }));

		expect(err.code).toBe("server_error");
		expect(wire.calls.every((call) => call.body?.includes(WRAPPED))).toBe(true);
	});
});
