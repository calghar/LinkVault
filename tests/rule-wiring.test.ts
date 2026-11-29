import { beforeEach, describe, expect, it } from "vitest";
import type { TFile } from "obsidian";
import { createFakeApp, loadFixtureVault } from "./fake-app";
// By path: the real `obsidian` types have no Notice log.
import { noticeLog, resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import { processInboxNote, processLink } from "../src/processor";
import { DEFAULT_SETTINGS, ruleDescription, type LinkVaultSettings } from "../src/settings";

const FIXTURES = loadFixtureVault();
const GITHUB = "Inbox/02-github-repo.md";
const SEEN = "Inbox/06-seen-before.md";
const SEEN_NOTE =
	'---\ntitle: "Seen before"\nurl: https://example.com/injection-survey/\n---\n\nBody.\n';
const TARGET = "Knowledge Base/Tools-Resources.md";
const EXTRACT = JSON.stringify({ title: "Cluster audit", keypoints: "kp", kind: "tool", domain: "k8s" });
const SECTION_REPLY = "MATCH: Talks & Videos";

function settingsWith(routingRules: string): LinkVaultSettings {
	return { ...DEFAULT_SETTINGS, provider: "ollama", routingRules };
}

// One run of the active note with the scripted replies; returns what the tests inspect.
async function run(routingRules: string, replies: string[], active = GITHUB) {
	const app = createFakeApp({ ...FIXTURES, [SEEN]: SEEN_NOTE });
	app.setActive(active);
	const llm = scriptLLM(replies);
	const settings = settingsWith(routingRules);
	const outcome = await processInboxNote(app, settings, app.vault.getAbstractFileByPath(active) as TFile);
	return { app, llm, settings, outcome };
}

beforeEach(resetNotices);

describe("routing rule wiring", () => {
	it("rule-skips-match", async () => {
		const { app, llm, outcome } = await run("github.com -> Tools-Resources", [EXTRACT, SECTION_REPLY]);

		// Extract and section match only: no file-match and no new-note call.
		expect(llm.requests).toHaveLength(2);
		expect(outcome).toEqual({ kind: "filed", title: "Cluster audit", target: "Tools-Resources", section: "Talks & Videos" });
		expect(app.readFile(TARGET)).toContain("| Cluster audit | [Link](https://github.com/example-org/cluster-audit-lite) | kp |");
	});

	it("rule-skips-match with a section also skips the section match", async () => {
		const { app, llm, outcome } = await run("github.com -> Tools-Resources > open-source tools", [EXTRACT]);

		expect(llm.requests).toHaveLength(1);
		expect(outcome).toEqual({ kind: "filed", title: "Cluster audit", target: "Tools-Resources", section: "Open-Source Tools" });
		const text = app.readFile(TARGET);
		expect(text.indexOf("Cluster audit")).toBeGreaterThan(text.indexOf("## Open-Source Tools"));
		expect(text.indexOf("Cluster audit")).toBeLessThan(text.indexOf("## Talks & Videos"));
	});

	it("rule-missing-target", async () => {
		const { app, llm, outcome } = await run("github.com -> No-Such-Note", [EXTRACT]);

		expect(outcome).toEqual({ kind: "left", reason: "rule target No-Such-Note not found" });
		expect(llm.requests).toHaveLength(1);
		expect(app.trashed).toEqual([]);
		expect(app.readFile(TARGET)).toBe(FIXTURES[TARGET]);

		resetNotices();
		const noted = createFakeApp(FIXTURES);
		noted.setActive(GITHUB);
		scriptLLM([EXTRACT]);
		await processLink(noted, settingsWith("github.com -> No-Such-Note"));
		expect(noticeLog).toEqual(["LinkVault: left in Inbox — rule target No-Such-Note not found."]);
	});

	it("rule-missing-section", async () => {
		const { llm, outcome } = await run("github.com -> Tools-Resources > No Such Section", [EXTRACT, SECTION_REPLY]);

		// Section matching runs as without a rule, and the filing is flagged for review.
		expect(llm.requests).toHaveLength(2);
		expect(outcome).toEqual({
			kind: "filed",
			title: "Cluster audit",
			target: "Tools-Resources",
			section: "Talks & Videos",
			reviewReason: "rule section missing",
		});
	});

	it("rule-duplicate", async () => {
		const { app, llm, outcome } = await run("example.com -> AI-Security", ["{}"], SEEN);

		expect(outcome).toEqual({ kind: "duplicate", existing: "AI-Security" });
		expect(llm.requests).toHaveLength(1);
		expect(app.trashed).toEqual([]);
		expect(app.readFile("Knowledge Base/AI-Security.md")).toBe(FIXTURES["Knowledge Base/AI-Security.md"]);
	});

	it("empty rules text changes nothing", async () => {
		const replies = [EXTRACT, "MATCH: Tools-Resources", SECTION_REPLY];
		const baseline = await run("", replies);
		for (const text of ["  \n", "# only a comment\n", "not a rule", undefined as unknown as string]) {
			const other = await run(text, replies);
			expect(other.llm.requests).toHaveLength(baseline.llm.requests.length);
			expect(other.llm.bodies()).toEqual(baseline.llm.bodies());
			expect(other.app.readFile(TARGET)).toBe(baseline.app.readFile(TARGET));
			expect(other.outcome).toEqual(baseline.outcome);
		}
	});

	it("settings tab text names the line of every bad rule", () => {
		expect(ruleDescription("github.com -> A")).not.toContain("Ignored");
		expect(ruleDescription("github.com -> A\n\nnonsense\n*.com -> B")).toContain(
			'Ignored: Line 3: missing "->"; Line 4: invalid pattern.'
		);
	});
});
