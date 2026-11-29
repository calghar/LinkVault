import { describe, expect, it } from "vitest";
import { setRequestUrl } from "./obsidian.stub";
import { testConnectionLines } from "../src/routing-model";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";

const app = {
	secretStorage: { getSecret: (): string | null => null, setSecret: (): void => undefined },
} as unknown as import("obsidian").App;

// A server that lists `models` and answers every chat call.
function serve(models: string[]): void {
	setRequestUrl((options) =>
		Promise.resolve(
			options.method === "GET"
				? { status: 200, json: { data: models.map((id) => ({ id })) } }
				: { status: 200, json: { choices: [{ message: { content: "ok" } }] } }
		)
	);
}

const base: LinkVaultSettings = {
	...DEFAULT_SETTINGS,
	provider: "openai-compatible",
	openaiCompatBaseUrl: "http://localhost:1234/v1",
	model: "main-model",
};

describe("test connection with a routing model", () => {
	it("reports only the main model when no routing model is set", async () => {
		serve(["main-model", "tiny"]);
		expect(await testConnectionLines(app, base)).toEqual([
			"Connection successful",
			"Model: main-model",
		]);
	});

	it("tests both models and names the routing model", async () => {
		serve(["main-model", "tiny"]);
		expect(await testConnectionLines(app, { ...base, routingModel: "tiny" })).toEqual([
			"Connection successful",
			"Model: main-model",
			"Routing model: tiny",
			"Model: tiny",
		]);
	});

	it("labels a routing model failure", async () => {
		serve(["main-model"]);
		await expect(
			testConnectionLines(app, { ...base, routingModel: "tiny" })
		).rejects.toThrow('Routing model "tiny" failed: model_not_found');
	});
});
