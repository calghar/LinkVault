import { beforeEach, describe, expect, it } from "vitest";
import { createFakeApp, loadFixtureVault, type FakeApp } from "./fake-app";
import { scriptLLM } from "./scripted-llm";
import { noticeLog, resetNotices } from "./obsidian.stub";
import { processLink } from "../src/processor";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";

const settings: LinkVaultSettings = { ...DEFAULT_SETTINGS, provider: "ollama" };
const INBOX_NOTE = "Inbox/02-github-repo.md";
const FM_TITLE = "example-org/cluster-audit-lite";
const FM_URL = "https://github.com/example-org/cluster-audit-lite";
const EXTRACT_OK = JSON.stringify({
	title: "Cluster audit",
	keypoints: "kp",
	kind: "tool",
	domain: "k8s",
});

const snapshot = (app: FakeApp): Record<string, string> =>
	Object.fromEntries(app.listFiles().map((p) => [p, app.readFile(p)]));

function openInbox(files = loadFixtureVault()): FakeApp {
	const app = createFakeApp(files);
	app.setActive(INBOX_NOTE);
	return app;
}

beforeEach(() => {
	resetNotices();
});

describe("processLink failure and edge paths", () => {
	it("no active file", async () => {
		const llm = scriptLLM([]);
		const app = createFakeApp(loadFixtureVault());
		const before = snapshot(app);

		await processLink(app, settings);

		expect(noticeLog).toEqual(["No active file open."]);
		expect(llm.requests).toHaveLength(0);
		expect(snapshot(app)).toEqual(before);
		expect(app.trashed).toEqual([]);
	});

	it("active file outside Inbox", async () => {
		const llm = scriptLLM([]);
		const app = createFakeApp(loadFixtureVault());
		app.setActive("Knowledge Base/AI-Security.md");
		const before = snapshot(app);

		await processLink(app, settings);

		expect(noticeLog).toEqual(['Active file is not in the "Inbox" folder.']);
		expect(llm.requests).toHaveLength(0);
		expect(snapshot(app)).toEqual(before);
		expect(app.trashed).toEqual([]);
	});

	it("empty KB", async () => {
		const llm = scriptLLM([EXTRACT_OK]);
		const inboxOnly = Object.fromEntries(
			Object.entries(loadFixtureVault()).filter(([p]) => p.startsWith("Inbox/"))
		);
		const app = openInbox(inboxOnly);
		const before = snapshot(app);

		await processLink(app, settings);

		expect(noticeLog).toEqual(['LinkVault: no KB notes found in "Knowledge Base".']);
		expect(llm.requests).toHaveLength(1);
		expect(snapshot(app)).toEqual(before);
		expect(app.trashed).toEqual([]);
	});

	it("malformed extract reply uses fallback title", async () => {
		const llm = scriptLLM([
			"this is not JSON",
			"MATCH: Tools-Resources",
			"Open-Source Tools",
		]);
		const app = openInbox();
		const before = snapshot(app);

		await processLink(app, settings);

		const row = `| ${FM_TITLE} | [Link](${FM_URL}) |  |`;
		const target = "Knowledge Base/Tools-Resources.md";
		const after = app.readFile(target);
		expect(after.split("\n").filter((l) => l.includes("[Link]("))).toEqual([row]);
		expect(after.replace(`${row}\n`, "")).toBe(before[target]);
		expect(noticeLog).toEqual([
			`"${FM_TITLE}" -> Tools-Resources > Open-Source Tools`,
		]);
		expect(llm.requests).toHaveLength(3);
		expect(app.trashed).toEqual([INBOX_NOTE]);
	});

	it("no usable new-note name leaves the link in Inbox", async () => {
		const llm = scriptLLM([
			EXTRACT_OK,
			"NEW: Topic-Name",
			JSON.stringify({ name: "descriptive-theme-name" }),
		]);
		const app = openInbox();
		const before = snapshot(app);
		expect(settings.afterProcessing).toBe("trash");

		await processLink(app, settings);

		expect(noticeLog).toEqual([
			'LinkVault: could not name a note for "Cluster audit" — left in Inbox.',
		]);
		expect(llm.requests).toHaveLength(3);
		expect(snapshot(app)).toEqual(before);
		expect(app.trashed).toEqual([]);
	});

	it("provider error at file match aborts with a notice", async () => {
		const llm = scriptLLM([
			EXTRACT_OK,
			{ status: 401, json: { error: "bad key" } },
		]);
		const app = openInbox();
		const before = snapshot(app);

		await processLink(app, settings);

		expect(noticeLog).toEqual([
			'LinkVault: Authentication failed (401): {"error":"bad key"}',
		]);
		expect(llm.requests).toHaveLength(2);
		expect(snapshot(app)).toEqual(before);
		expect(app.trashed).toEqual([]);
	});

	it("empty url skips duplicate check", async () => {
		const files = loadFixtureVault();
		files[INBOX_NOTE] = files[INBOX_NOTE].replace(/^url:.*\n/m, "");
		const llm = scriptLLM([EXTRACT_OK, "MATCH: Tools-Resources", "Open-Source Tools"]);
		const app = openInbox(files);

		await processLink(app, settings);

		expect(app.readFile("Knowledge Base/Tools-Resources.md")).toContain(
			"| Cluster audit | [Link]() | kp |"
		);
		expect(noticeLog).toEqual(["\"Cluster audit\" -> Tools-Resources > Open-Source Tools"]);
		expect(llm.requests).toHaveLength(3);
		expect(app.trashed).toEqual([INBOX_NOTE]);
	});
});
