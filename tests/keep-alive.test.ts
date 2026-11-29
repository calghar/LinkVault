import { beforeEach, describe, it, expect } from "vitest";
import {
	PROMPT,
	providerFor,
	replyWith,
	setupWire,
	wire,
} from "./provider-wire.helpers";
import { isValidKeepAlive } from "../src/settings";

setupWire();

beforeEach(() => {
	replyWith({
		status: 200,
		json: { response: "ok", choices: [{ message: { content: "ok" } }] },
	});
});

function sentBody(): Record<string, unknown> {
	return JSON.parse(wire.calls[0]?.body ?? "{}") as Record<string, unknown>;
}

describe("Ollama keep_alive", () => {
	it("keep_alive omitted when empty", async () => {
		await providerFor({ provider: "ollama", ollamaKeepAlive: "" }).ask(PROMPT);

		expect(sentBody()).not.toHaveProperty("keep_alive");
	});

	it("keep_alive sent when set", async () => {
		await providerFor({ provider: "ollama", ollamaKeepAlive: "10m" }).ask(PROMPT);
		expect(sentBody().keep_alive).toBe("10m");

		wire.calls = [];
		await providerFor({ provider: "ollama", ollamaKeepAlive: "-1" }).ask(PROMPT);
		expect(sentBody().keep_alive).toBe(-1);
	});

	it("invalid keep_alive is not sent", async () => {
		await providerFor({ provider: "ollama", ollamaKeepAlive: "10x" }).ask(PROMPT);

		expect(sentBody()).not.toHaveProperty("keep_alive");
	});

	it("other providers never carry keep_alive", async () => {
		await providerFor({ provider: "openrouter", ollamaKeepAlive: "10m" }).ask(PROMPT);

		expect(sentBody()).not.toHaveProperty("keep_alive");
	});
});

describe("isValidKeepAlive", () => {
	it("isValidKeepAlive accepts 10m, -1, 300 and rejects 10x", () => {
		for (const value of ["10m", "-1", "300", "30s", "2h", "0"]) {
			expect(isValidKeepAlive(value)).toBe(true);
		}
		for (const value of ["10x", "", "m", "1.5h", "10 m", "1d"]) {
			expect(isValidKeepAlive(value)).toBe(false);
		}
	});
});
