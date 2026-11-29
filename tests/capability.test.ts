import { beforeEach, describe, expect, it } from "vitest";
import { setRequestUrl, type RequestOptions } from "./obsidian.stub";
import {
	capabilityHints,
	ollamaCapabilityHints,
	parseOllamaModelInfo,
} from "../src/llm";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";

const MODEL = "granite4.1:3b-q4_K_M";
const GRANITE_WINDOW = 131072;

// Shape of an /api/show reply for a 3B Granite model.
const GRANITE_SHOW = {
	details: {
		family: "granite",
		parameter_size: "3.4B",
		quantization_level: "Q4_K_M",
	},
	model_info: {
		"general.architecture": "granite",
		"general.parameter_count": 3400000000,
		"granite.context_length": GRANITE_WINDOW,
		"granite.embedding_length": 2560,
	},
};
const TAGS = { models: [{ name: MODEL }, { name: "llama3.2:latest" }] };

function settingsFor(overrides: Partial<LinkVaultSettings> = {}): LinkVaultSettings {
	return { ...DEFAULT_SETTINGS, provider: "ollama", model: MODEL, ollamaNumCtx: 8192, ...overrides };
}

const showWithSize = (parameter_size: unknown) => ({
	...GRANITE_SHOW,
	details: { ...GRANITE_SHOW.details, parameter_size },
});

describe("parseOllamaModelInfo", () => {
	it("reads the window and size from a Granite payload", () => {
		expect(parseOllamaModelInfo(GRANITE_SHOW)).toEqual({
			contextLength: GRANITE_WINDOW,
			billions: 3.4,
		});
	});

	it("reads millions as a fraction of a billion", () => {
		expect(parseOllamaModelInfo(showWithSize("500M")).billions).toBeCloseTo(0.5);
	});

	it("gives nulls for payloads it does not understand", () => {
		const empty = { contextLength: null, billions: null };
		for (const payload of [null, undefined, "x", 3, {}, { model_info: null }]) {
			expect(parseOllamaModelInfo(payload)).toEqual(empty);
		}
	});
});

describe("capabilityHints", () => {
	it("missing model hint", () => {
		const hints = capabilityHints(settingsFor({ model: "qwen3:4b" }), TAGS, GRANITE_SHOW);

		expect(hints).toHaveLength(1);
		expect(hints[0]).toContain('"qwen3:4b" is not installed');
		expect(hints[0]).toContain("ollama pull qwen3:4b");
	});

	it("a bare name matches its :latest tag", () => {
		expect(
			capabilityHints(settingsFor({ model: "llama3.2", modelProfile: "small" }), TAGS, null)
		).toEqual([]);
	});

	it("num_ctx above window hint", () => {
		const hints = capabilityHints(
			settingsFor({ ollamaNumCtx: GRANITE_WINDOW + 1, modelProfile: "small" }),
			TAGS,
			GRANITE_SHOW
		);

		expect(hints).toHaveLength(1);
		expect(hints[0]).toContain(String(GRANITE_WINDOW + 1));
		expect(hints[0]).toContain(String(GRANITE_WINDOW));
		expect(
			capabilityHints(
				settingsFor({ ollamaNumCtx: GRANITE_WINDOW, modelProfile: "small" }),
				TAGS,
				GRANITE_SHOW
			)
		).toEqual([]);
	});

	it("small model suggests profile", () => {
		const hints = capabilityHints(settingsFor(), TAGS, GRANITE_SHOW);

		expect(hints).toHaveLength(1);
		expect(hints[0]).toContain("Small local model");
		expect(capabilityHints(settingsFor({ modelProfile: "small" }), TAGS, GRANITE_SHOW)).toEqual([]);
		expect(capabilityHints(settingsFor(), TAGS, showWithSize("8B"))).toHaveLength(1);
		expect(capabilityHints(settingsFor(), TAGS, showWithSize("8.1B"))).toEqual([]);
		expect(capabilityHints(settingsFor(), TAGS, showWithSize("70B"))).toEqual([]);
	});

	it("unparseable parameter_size gives no hint", () => {
		for (const size of ["unknown", "", 3, null, undefined, "3.4 billion"]) {
			expect(capabilityHints(settingsFor(), TAGS, showWithSize(size))).toEqual([]);
		}
		expect(capabilityHints(settingsFor(), TAGS, { model_info: {} })).toEqual([]);
	});

	it("gives no hint when /api/tags is unusable", () => {
		for (const tags of [null, {}, { models: "x" }]) {
			expect(capabilityHints(settingsFor(), tags, GRANITE_SHOW)).toEqual([]);
		}
	});

	it("never changes the settings", () => {
		const settings = Object.freeze(settingsFor({ ollamaNumCtx: GRANITE_WINDOW + 1 }));
		const before = JSON.stringify(settings);

		expect(capabilityHints(settings, TAGS, GRANITE_SHOW)).toHaveLength(2);
		expect(JSON.stringify(settings)).toBe(before);
	});
});

describe("ollamaCapabilityHints", () => {
	let calls: RequestOptions[];

	beforeEach(() => {
		calls = [];
		setRequestUrl((options) => {
			calls.push(options);
			const json = options.url.endsWith("/api/tags") ? TAGS : GRANITE_SHOW;
			return Promise.resolve({ status: 200, json });
		});
	});

	it("asks /api/tags and /api/show for the configured model", async () => {
		const hints = await ollamaCapabilityHints(settingsFor({ ollamaHost: "http://h:11434/" }));

		expect(calls.map((c) => c.url)).toEqual(["http://h:11434/api/tags", "http://h:11434/api/show"]);
		expect(JSON.parse(calls[1]?.body ?? "{}")).toEqual({ model: MODEL });
		expect(hints).toHaveLength(1);
	});

	it("gives no hints when the server fails", async () => {
		setRequestUrl(() => Promise.reject(new Error("connect ECONNREFUSED")));
		expect(await ollamaCapabilityHints(settingsFor())).toEqual([]);

		setRequestUrl(() => Promise.resolve({ status: 500 }));
		expect(await ollamaCapabilityHints(settingsFor())).toEqual([]);
	});
});
