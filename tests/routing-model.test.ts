import { beforeEach, describe, expect, it } from "vitest";
import { createFakeApp, loadFixtureVault } from "./fake-app";
import { noticeLog, resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import { processLink } from "../src/processor";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";

const FIXTURES = loadFixtureVault();
const EXTRACT = JSON.stringify({
	title: "Indirect Prompt Injection Attacks",
	keypoints: "Benchmark of injection attacks on tool-using agents",
	kind: "paper",
	domain: "ai security",
});
const REPLIES = [EXTRACT, "MATCH: AI-Security", "MATCH: AI Red-Teaming & Evaluation"];

async function modelsUsed(overrides: Partial<LinkVaultSettings>): Promise<string[]> {
	const app = createFakeApp(FIXTURES);
	app.setActive("Inbox/01-arxiv-paper.md");
	const llm = scriptLLM(REPLIES);
	await processLink(app, {
		...DEFAULT_SETTINGS,
		provider: "ollama",
		model: "main-model",
		afterProcessing: "keep",
		...overrides,
	});
	return llm.bodies().map((b) => (JSON.parse(b) as { model: string }).model);
}

beforeEach(resetNotices);

describe("routing model", () => {
	it("routing model used for file and section match only", async () => {
		expect(await modelsUsed({ routingModel: "tiny-router" })).toEqual([
			"main-model",
			"tiny-router",
			"tiny-router",
		]);
		expect(noticeLog).toHaveLength(1);
	});

	it("empty routing model uses main model", async () => {
		expect(await modelsUsed({ routingModel: "  " })).toEqual([
			"main-model",
			"main-model",
			"main-model",
		]);
	});
});
