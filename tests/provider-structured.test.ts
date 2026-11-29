import { beforeEach, describe, expect, it } from "vitest";
import {
	PROMPT,
	RETRY_ATTEMPTS,
	providerFor,
	rejection,
	replyWith,
	setupWire,
	wire,
} from "./provider-wire.helpers";
import { createFakeApp, loadFixtureVault } from "./fake-app";
import { resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import { processLink } from "../src/processor";
import { structuredOptions } from "../src/profile";
import { DEFAULT_SETTINGS } from "../src/settings";

const SCHEMA = { type: "object", properties: { name: { type: "string" } } };
const STANDARD_BODY =
	'{"model":"test-model","prompt":"Classify this link.","stream":false,"options":{"temperature":0,"num_ctx":8192,"num_predict":300}}';
const OK = { status: 200, json: { response: "ok" } };

setupWire();
beforeEach(() => replyWith(OK));

const bodyAt = (index: number) =>
	JSON.parse(wire.calls[index]?.body ?? "{}") as Record<string, unknown>;
const ollama = () => providerFor({ provider: "ollama" });

describe("Ollama structured output", () => {
	it("format sent only when schema given", async () => {
		await ollama().ask(PROMPT, { format: SCHEMA });
		await ollama().ask(PROMPT, {});
		await ollama().ask(PROMPT);

		expect(bodyAt(0).format).toEqual(SCHEMA);
		expect(bodyAt(1)).not.toHaveProperty("format");
		expect(bodyAt(2)).not.toHaveProperty("format");
	});

	it("4xx retries once without format", async () => {
		let status = 400;
		wire.reply = () =>
			Promise.resolve(
				wire.calls.length === 1
					? { status, json: { error: "bad format" } }
					: OK
			);

		expect(await ollama().ask(PROMPT, { format: SCHEMA })).toBe("ok");
		expect(wire.calls).toHaveLength(2);
		expect(bodyAt(0)).toHaveProperty("format");
		expect(wire.calls[1]?.body).toBe(STANDARD_BODY);

		wire.calls = [];
		status = 404;
		expect(await ollama().ask(PROMPT, { format: SCHEMA })).toBe("ok");
		expect(wire.calls).toHaveLength(2);
	});

	it("a second 4xx is thrown, not retried again", async () => {
		replyWith({ status: 400, json: { error: "bad" } });
		const err = await rejection(() => ollama().ask(PROMPT, { format: SCHEMA }));

		expect(err.status).toBe(400);
		expect(wire.calls).toHaveLength(2);
	});

	it("429 is not treated as schema rejection", async () => {
		replyWith({ status: 429, text: "slow down" });
		const err = await rejection(() => ollama().ask(PROMPT, { format: SCHEMA }));

		expect(err.code).toBe("rate_limited");
		expect(wire.calls).toHaveLength(RETRY_ATTEMPTS);
		expect(wire.calls.every((c) => c.body?.includes('"format"'))).toBe(true);
	});

	it("5xx is not treated as schema rejection", async () => {
		replyWith({ status: 500, text: "boom" });
		await rejection(() => ollama().ask(PROMPT, { format: SCHEMA }));

		expect(wire.calls).toHaveLength(RETRY_ATTEMPTS);
		expect(wire.calls.every((c) => c.body?.includes('"format"'))).toBe(true);
	});

	it("standard body unchanged", async () => {
		await providerFor({ provider: "ollama", modelProfile: "standard" }).ask(PROMPT);

		expect(wire.calls[0]?.body).toBe(STANDARD_BODY);
	});

	it("anthropic and openrouter ignore the option", async () => {
		replyWith({
			status: 200,
			json: { content: [{ text: "ok" }], choices: [{ message: { content: "ok" } }] },
		});
		await providerFor({ provider: "anthropic" }).ask(PROMPT, { format: SCHEMA });
		await providerFor({ provider: "openrouter" }).ask(PROMPT, { format: SCHEMA });

		expect(wire.calls).toHaveLength(2);
		for (const index of [0, 1]) expect(bodyAt(index)).not.toHaveProperty("format");
	});
});

describe("structuredOptions", () => {
	const small = { ...DEFAULT_SETTINGS, modelProfile: "small" as const };

	it("small profile gives a schema for extract and new-note only", () => {
		expect(structuredOptions(small, "extractPrompt")?.format).toBeDefined();
		expect(structuredOptions(small, "newNotePrompt")?.format).toBeDefined();
		expect(structuredOptions(small, "fileMatchPrompt")).toBeUndefined();
		expect(structuredOptions(small, "sectionMatchPrompt")).toBeUndefined();
	});

	it("standard and unknown profiles give none", () => {
		expect(structuredOptions(DEFAULT_SETTINGS, "extractPrompt")).toBeUndefined();
		const unknown = { ...small, modelProfile: "other" } as unknown as typeof small;
		expect(structuredOptions(unknown, "newNotePrompt")).toBeUndefined();
	});
});

describe("processLink structured output", () => {
	const FIXTURES = loadFixtureVault();
	beforeEach(resetNotices);

	async function formats(modelProfile: "standard" | "small"): Promise<boolean[]> {
		const app = createFakeApp(FIXTURES);
		app.setActive("Inbox/02-github-repo.md");
		const llm = scriptLLM([
			'{"title":"t","keypoints":"k","kind":"tool","domain":"d"}',
			"NEW: Kubernetes-Auditing",
			'{"name":"Kubernetes-Security-Tools","tags":["k"],"description":"d","section":"Audit Tools"}',
		]);
		await processLink(app, { ...DEFAULT_SETTINGS, provider: "ollama", modelProfile });
		return llm.bodies().map((body) => body.includes('"format"'));
	}

	it("small sends format on extract and new-note, not on file match", async () => {
		expect(await formats("small")).toEqual([true, false, true]);
	});

	it("standard sends no format", async () => {
		expect(await formats("standard")).toEqual([false, false, false]);
	});
});
