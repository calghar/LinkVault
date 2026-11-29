import { beforeEach, describe, expect, it } from "vitest";
import { createFakeApp, loadFixtureVault } from "./fake-app";
import { resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import { processLink } from "../src/processor";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";
import { truncate, truncateAtWord } from "../src/vault";

const FIXTURES = loadFixtureVault();
const ARXIV = "Inbox/01-arxiv-paper.md";
const AI_SECURITY = "Knowledge Base/AI-Security.md";
const LONG_KEYPOINTS =
	"Benchmark of injection attacks on tool-using agents across seven frameworks and four defences";
const ROW_PREFIX = "| Indirect Prompt Injection Attacks | [Link](https://arxiv.org/abs/2601.00001) | ";

async function filedRow(modelProfile: LinkVaultSettings["modelProfile"]) {
	const app = createFakeApp(FIXTURES);
	app.setActive(ARXIV);
	scriptLLM([
		JSON.stringify({
			title: "Indirect Prompt Injection Attacks",
			keypoints: LONG_KEYPOINTS,
			kind: "paper",
			domain: "ai security",
		}),
		"MATCH: AI-Security",
		"MATCH: AI Red-Teaming & Evaluation",
	]);
	await processLink(app, {
		...DEFAULT_SETTINGS,
		provider: "ollama",
		afterProcessing: "keep",
		modelProfile,
	});
	return app
		.readFile(AI_SECURITY)
		.split("\n")
		.find((line) => line.startsWith(ROW_PREFIX));
}

beforeEach(resetNotices);

describe("truncateAtWord", () => {
	it("cuts at last space", () => {
		expect(truncateAtWord("alpha beta gamma delta", 20)).toBe("alpha beta gamma...");
	});

	it("hard cut when no space after 60%", () => {
		expect(truncateAtWord("abcdefghij klmnopqrstuvwxyz", 20)).toBe("abcdefghij klmnop...");
		expect(truncateAtWord("abcdefghijklmnopqrstuvwxyz", 20)).toBe("abcdefghijklmnopq...");
	});

	it("short value unchanged", () => {
		expect(truncateAtWord("alpha beta", 20)).toBe("alpha beta");
		expect(truncateAtWord("a".repeat(20), 20)).toBe("a".repeat(20));
	});
});

describe("extractMetadata truncation by profile", () => {
	it("small never cuts mid-word", async () => {
		expect(await filedRow("small")).toBe(
			`${ROW_PREFIX}Benchmark of injection attacks on tool-using agents across seven frameworks... |`
		);
	});

	it("standard output equals the 1.2.0 cut", async () => {
		expect(await filedRow("standard")).toBe(
			`${ROW_PREFIX}${truncate(LONG_KEYPOINTS, 80)} |`
		);
		expect(truncate(LONG_KEYPOINTS, 80)).toBe(
			"Benchmark of injection attacks on tool-using agents across seven frameworks a..."
		);
	});
});
