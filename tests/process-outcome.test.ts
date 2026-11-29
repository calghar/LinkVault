import { beforeEach, describe, expect, it } from "vitest";
import type { TFile } from "obsidian";
import { createFakeApp, loadFixtureVault } from "./fake-app";
// By path: the real `obsidian` types have no Notice log.
import { noticeLog, resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import { processInboxNote, processLink, type Outcome } from "../src/processor";
import { DEFAULT_SETTINGS } from "../src/settings";

const SETTINGS = { ...DEFAULT_SETTINGS, provider: "ollama" as const };
const FIXTURES = loadFixtureVault();
const ARXIV = "Inbox/01-arxiv-paper.md";
const GITHUB = "Inbox/02-github-repo.md";
const SEEN = "Inbox/06-seen-before.md";
const SEEN_NOTE =
	'---\ntitle: "Seen before"\nurl: https://example.com/injection-survey/\n---\n\nBody.\n';
const ARXIV_EXTRACT = JSON.stringify({
	title: "Indirect Prompt Injection Attacks",
	keypoints: "Benchmark of injection attacks on tool-using agents",
	kind: "paper",
	domain: "ai security",
});
const GITHUB_EXTRACT = JSON.stringify({
	title: "Cluster audit",
	keypoints: "kp",
	kind: "tool",
	domain: "k8s",
});
const UNNAMED_REPLIES = [
	GITHUB_EXTRACT,
	"NEW: Topic-Name",
	JSON.stringify({ name: "descriptive-theme-name" }),
];
const SECTION = "AI Red-Teaming & Evaluation";

function setup(
	replies: (string | { status: number; json: unknown })[],
	active: string,
	files: Record<string, string> = FIXTURES
) {
	const app = createFakeApp({ ...files, [SEEN]: SEEN_NOTE });
	app.setActive(active);
	scriptLLM(replies);
	return app;
}

const core = (app: ReturnType<typeof setup>, path: string): Promise<Outcome> =>
	processInboxNote(app, SETTINGS, app.vault.getAbstractFileByPath(path) as TFile);

const inboxOnly = Object.fromEntries(
	Object.entries(FIXTURES).filter(([path]) => path.startsWith("Inbox/"))
);

beforeEach(resetNotices);

describe("processInboxNote outcomes", () => {
	it("filed", async () => {
		const app = setup([ARXIV_EXTRACT, "MATCH: AI-Security", `MATCH: ${SECTION}`], ARXIV);

		expect(await core(app, ARXIV)).toEqual({
			kind: "filed",
			title: "Indirect Prompt Injection Attacks",
			target: "AI-Security",
			section: SECTION,
		});
		expect(noticeLog).toEqual([]);
		expect(app.trashed).toEqual([ARXIV]);
	});

	it("duplicate", async () => {
		const app = setup(["{}", "MATCH: AI-Security"], SEEN);

		expect(await core(app, SEEN)).toEqual({ kind: "duplicate", existing: "AI-Security" });
		expect(noticeLog).toEqual([]);
		expect(app.trashed).toEqual([]);
	});

	it("left-unnamed", async () => {
		const app = setup(UNNAMED_REPLIES, GITHUB);

		expect(await core(app, GITHUB)).toEqual({ kind: "left-unnamed", title: "Cluster audit" });
		expect(noticeLog).toEqual([]);
		expect(app.trashed).toEqual([]);
	});

	it("no-kb-files", async () => {
		const app = setup([GITHUB_EXTRACT], GITHUB, inboxOnly);

		expect(await core(app, GITHUB)).toEqual({ kind: "no-kb-files" });
		expect(noticeLog).toEqual([]);
	});

	it("notice texts unchanged", async () => {
		const notices = async (
			replies: Parameters<typeof setup>[0],
			active: string,
			files?: Record<string, string>
		) => {
			resetNotices();
			await processLink(setup(replies, active, files), SETTINGS);
			return [...noticeLog];
		};

		expect(await notices([ARXIV_EXTRACT, "MATCH: AI-Security", `MATCH: ${SECTION}`], ARXIV)).toEqual([
			`"Indirect Prompt Injection Attacks" -> AI-Security > ${SECTION}`,
		]);
		expect(await notices(["{}", "MATCH: AI-Security"], SEEN)).toEqual([
			"LinkVault: already filed in AI-Security — nothing written.",
		]);
		expect(await notices(UNNAMED_REPLIES, GITHUB)).toEqual([
			'LinkVault: could not name a note for "Cluster audit" — left in Inbox.',
		]);
		expect(await notices([GITHUB_EXTRACT], GITHUB, inboxOnly)).toEqual([
			'LinkVault: no KB notes found in "Knowledge Base".',
		]);
		expect(
			await notices([GITHUB_EXTRACT, { status: 401, json: { error: "bad key" } }], GITHUB)
		).toEqual(['LinkVault: Authentication failed (401): {"error":"bad key"}']);
	});
});
