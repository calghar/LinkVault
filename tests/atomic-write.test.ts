import { beforeEach, describe, expect, it } from "vitest";
import { createFakeApp, loadFixtureVault } from "./fake-app";
// By path: the real `obsidian` types have no Notice log.
import {
	noticeLog,
	requestUrl,
	resetNotices,
	setRequestUrl,
} from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import { processLink } from "../src/processor";
import { DEFAULT_SETTINGS } from "../src/settings";
import { INDEX_BEGIN, rebuildKBIndex } from "../src/vault";

const FIXTURES = loadFixtureVault();
const ARXIV = "Inbox/01-arxiv-paper.md";
const AI_SECURITY = "Knowledge Base/AI-Security.md";
const INDEX = "Knowledge Base/Index.md";
const SETTINGS = { ...DEFAULT_SETTINGS, provider: "ollama" as const };
const ARXIV_ROW =
	"| Indirect Prompt Injection Attacks | [Link](https://arxiv.org/abs/2601.00001) | Benchmark of injection attacks on tool-using agents |";
const USER_EDIT = "\nA line the user typed while the section prompt ran.\n";

beforeEach(resetNotices);

describe("atomic writes", () => {
	it("edit between read and write survives", async () => {
		const app = createFakeApp(FIXTURES);
		app.setActive(ARXIV);
		scriptLLM([
			JSON.stringify({
				title: "Indirect Prompt Injection Attacks",
				keypoints: "Benchmark of injection attacks on tool-using agents",
				kind: "paper",
				domain: "ai security",
			}),
			"MATCH: AI-Security",
			"MATCH: AI Red-Teaming & Evaluation",
		]);

		// The section prompt is the last LLM call after the plugin's read of the note.
		const scripted = requestUrl;
		let calls = 0;
		setRequestUrl(async (options) => {
			calls++;
			const reply = await scripted(options);
			if (calls === 3) {
				const file = app.vault.getAbstractFileByPath(AI_SECURITY);
				if (!file) throw new Error("fixture missing");
				await app.vault.modify(file as never, FIXTURES[AI_SECURITY] + USER_EDIT);
			}
			return reply;
		});

		await processLink(app, SETTINGS);

		const result = app.readFile(AI_SECURITY);
		expect(result).toContain(USER_EDIT);
		expect(result).toContain(`${ARXIV_ROW}\n`);
		expect(result.startsWith(FIXTURES[AI_SECURITY].slice(0, 200))).toBe(true);
	});

	it("malformed markers write nothing", async () => {
		const curated = `# Index\n\nMy notes.\n\n${INDEX_BEGIN}\nno end marker\n`;
		const app = createFakeApp({ ...FIXTURES, [INDEX]: curated });

		await rebuildKBIndex(app, SETTINGS);

		expect(app.readFile(INDEX)).toBe(curated);
		expect(noticeLog).toEqual([
			"LinkVault: index markers are malformed — fix them and rebuild. No changes written.",
		]);
		for (const [path, text] of Object.entries(FIXTURES)) {
			if (path !== INDEX) expect(app.readFile(path)).toBe(text);
		}
	});
});
