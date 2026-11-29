import { beforeEach, describe, expect, it } from "vitest";
import type { TFile } from "obsidian";
import { createFakeApp, loadFixtureVault } from "./fake-app";
// By path: the real `obsidian` types have no Notice log.
import { noticeLog, resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import { findLinkNoteByUrl } from "../src/link-notes/dedupe";
import { processInboxNote } from "../src/processor";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";
import { planUndo, removeRow, undoRun, undoSummary, type FilingRecord, type UndoReport } from "../src/undo";
import { findDuplicate } from "../src/vault";

const SETTINGS = { ...DEFAULT_SETTINGS, provider: "ollama" as const };
const WITH_LINK_NOTES: LinkVaultSettings = { ...SETTINGS, createLinkNotes: true };
const GITHUB_URL = "https://github.com/example-org/cluster-audit-lite";
const FIXTURES = loadFixtureVault();
const ARXIV = "Inbox/01-arxiv-paper.md";
const GITHUB = "Inbox/02-github-repo.md";
const BLOG = "Inbox/03-blog-post.md";
const AI_SECURITY = "Knowledge Base/AI-Security.md";
const INDEX = "Knowledge Base/Index.md";
const CREATED = "Knowledge Base/Kubernetes-Security-Tools.md";
const SECTION = "AI Red-Teaming & Evaluation";

const ARXIV_EXTRACT = JSON.stringify({
	title: "Indirect Prompt Injection Attacks",
	keypoints: "Benchmark of injection attacks on tool-using agents",
	kind: "paper",
	domain: "ai security",
});
const GITHUB_REPLIES = [
	JSON.stringify({
		title: "cluster-audit-lite",
		keypoints: "Go RBAC and pod-security auditor",
		kind: "tool",
		domain: "kubernetes",
	}),
	"NEW: Kubernetes-Auditing",
	JSON.stringify({
		name: "Kubernetes-Security-Tools",
		tags: ["kubernetes"],
		description: "Tools for auditing Kubernetes clusters.",
		section: "Audit Tools",
	}),
];
const BLOG_REPLIES = [
	JSON.stringify({ title: "Blog", keypoints: "kp", kind: "blog", domain: "k8s" }),
	"MATCH: Kubernetes-Security-Tools",
];

type App = ReturnType<typeof createFakeApp>;

// Files `path` through the real core and returns the records it reported.
async function file(
	app: App,
	path: string,
	replies: string[],
	settings: LinkVaultSettings = SETTINGS
): Promise<FilingRecord[]> {
	const records: FilingRecord[] = [];
	scriptLLM(replies);
	await processInboxNote(app, settings, app.vault.getAbstractFileByPath(path) as TFile, (r) =>
		void records.push(r)
	);
	return records;
}

// eslint-disable-next-line no-unused-vars -- type-position parameter name
const edit = (app: App, path: string, fn: (text: string) => string) =>
	app.vault.process(app.vault.getAbstractFileByPath(path) as TFile, fn);

beforeEach(resetNotices);

const NOTE = "# T\n\n## A\n\n| Title | Link | Key Points |\n|---|---|---|\n| x | [Link](u) | k |\n\n## B\n\n| x | [Link](u) | k |\n";

describe("removeRow", () => {
	it("remove-row", () => {
		const row = "| x | [Link](u) | k |";

		const next = removeRow(NOTE, "A", row);

		expect(next).toBe(NOTE.replace(`${row}\n\n## B`, "\n## B"));
		expect(next).toContain("## B\n\n| x | [Link](u) | k |");
		expect(removeRow(NOTE, "A", "| y | [Link](u) | k |")).toBeNull();
		expect(removeRow(NOTE, "Missing", row)).toBeNull();
	});

	it("row-edited-untouched", async () => {
		const app = createFakeApp(FIXTURES);
		const records = await file(app, ARXIV, [ARXIV_EXTRACT, "MATCH: AI-Security", `MATCH: ${SECTION}`]);
		await edit(app, AI_SECURITY, (t) => t.replace("Benchmark of injection", "Edited injection"));
		const before = app.readFile(AI_SECURITY);

		const report = await undoRun(app, SETTINGS, records);

		expect(app.readFile(AI_SECURITY)).toBe(before);
		expect(report).toMatchObject({ rowsRemoved: 0, notesTrashed: 0, inboxTrashed: 1 });
		expect(report?.untouched).toEqual([{ path: AI_SECURITY, reason: "row was edited or removed" }]);
		expect(noticeLog.at(-1)).toContain(`Left unchanged: ${AI_SECURITY} (row was edited or removed).`);
	});
});

describe("undoRun", () => {
	it("created-unchanged-trashed", async () => {
		const app = createFakeApp(FIXTURES);
		const records = await file(app, GITHUB, GITHUB_REPLIES);
		expect(records).toEqual([
			expect.objectContaining({
				targetPath: CREATED,
				section: "Audit Tools",
				createdNote: true,
				contentAfter: app.readFile(CREATED),
				inboxPath: GITHUB,
				inboxTrashed: true,
			}),
		]);
		expect(app.readFile(INDEX)).toContain("Kubernetes-Security-Tools");

		const report = await undoRun(app, SETTINGS, records);

		expect(report).toMatchObject({ notesTrashed: 1, rowsRemoved: 0 });
		expect(app.trashed).toEqual([GITHUB, CREATED]);
		expect(app.readFile(INDEX)).not.toContain("Kubernetes-Security-Tools");
		expect(noticeLog.at(-1)).toContain("1 new notes moved to trash");
	});

	it("created-edited-kept", async () => {
		const app = createFakeApp(FIXTURES);
		const records = await file(app, GITHUB, GITHUB_REPLIES);
		await edit(app, CREATED, (t) => `${t}\nMy own notes\n`);

		const report = await undoRun(app, SETTINGS, records);

		expect(report).toMatchObject({ notesTrashed: 0, rowsRemoved: 1 });
		expect(app.trashed).toEqual([GITHUB]);
		expect(app.readFile(CREATED)).toContain("My own notes");
		expect(app.readFile(CREATED)).not.toContain("cluster-audit-lite");
	});

	it("batch-reverse-order", async () => {
		const app = createFakeApp(FIXTURES);
		const records = [
			...(await file(app, GITHUB, GITHUB_REPLIES)),
			...(await file(app, BLOG, BLOG_REPLIES)),
		];
		expect(records.map((r) => r.createdNote)).toEqual([true, false]);

		const report = await undoRun(app, SETTINGS, records);

		// Forward order would find the created note edited by the second row and keep it.
		expect(report).toMatchObject({ rowsRemoved: 1, notesTrashed: 1, untouched: [] });
		expect(app.trashed).toEqual([GITHUB, BLOG, CREATED]);
	});

	it("nothing-to-undo", async () => {
		const app = createFakeApp(FIXTURES);

		expect(await undoRun(app, SETTINGS, [])).toBeNull();

		expect(noticeLog).toEqual(["LinkVault: nothing to undo."]);
		expect(app.listFiles()).toEqual(Object.keys(FIXTURES).sort());
		expect(app.trashed).toEqual([]);
	});
});

describe("undoRun with link notes", () => {
	const linkNotes = (app: App) => app.listFiles().filter((p) => p.startsWith("Links/") && p.endsWith(".md"));

	it("undo trashes an unedited link note", async () => {
		const app = createFakeApp(FIXTURES);
		const records = await file(app, GITHUB, GITHUB_REPLIES, WITH_LINK_NOTES);
		const [path] = linkNotes(app);
		expect(records[0]).toMatchObject({ linkNotePath: path, inboxTrashed: true });
		expect(findLinkNoteByUrl(app, WITH_LINK_NOTES, GITHUB_URL)).not.toBeNull();

		const report = await undoRun(app, WITH_LINK_NOTES, records);

		expect(report).toMatchObject({ linkNotesTrashed: 1, notesTrashed: 1, untouched: [] });
		expect(app.trashed).toEqual([GITHUB, path, CREATED]);
		expect(linkNotes(app)).toEqual([]);
		expect(noticeLog.at(-1)).toContain("Link notes moved to trash: 1.");
		// The same URL no longer reads as already filed, by link note or by KB row.
		expect(findLinkNoteByUrl(app, WITH_LINK_NOTES, GITHUB_URL)).toBeNull();
		expect(await findDuplicate(app, WITH_LINK_NOTES, GITHUB_URL)).toBeNull();
	});

	it("undo keeps an edited link note and reports it", async () => {
		const app = createFakeApp(FIXTURES);
		const records = await file(app, GITHUB, GITHUB_REPLIES, WITH_LINK_NOTES);
		const [path] = linkNotes(app);
		await edit(app, path, (t) => t.replace("status: unread", "status: read"));

		const report = await undoRun(app, WITH_LINK_NOTES, records);

		expect(report).toMatchObject({ linkNotesTrashed: 0, notesTrashed: 1 });
		expect(report?.untouched).toEqual([{ path, reason: "link note was edited" }]);
		expect(linkNotes(app)).toEqual([path]);
		expect(noticeLog.at(-1)).toContain(`Left unchanged: ${path} (link note was edited).`);
		expect(noticeLog.at(-1)).not.toContain("Link notes moved to trash");
	});

	it("undo reports a link note that is already gone", async () => {
		const app = createFakeApp(FIXTURES);
		const records = await file(app, GITHUB, GITHUB_REPLIES, WITH_LINK_NOTES);
		const [path] = linkNotes(app);
		await app.fileManager.trashFile(app.vault.getAbstractFileByPath(path) as TFile);

		const report = await undoRun(app, WITH_LINK_NOTES, records);

		expect(report?.untouched).toEqual([{ path, reason: "link note no longer exists" }]);
	});

	it("batch undo trashes every link note it created", async () => {
		const app = createFakeApp(FIXTURES);
		const records = [
			...(await file(app, GITHUB, GITHUB_REPLIES, WITH_LINK_NOTES)),
			...(await file(app, BLOG, BLOG_REPLIES, WITH_LINK_NOTES)),
		];
		const paths = records.map((r) => r.linkNotePath);
		expect(paths.every((p) => typeof p === "string")).toBe(true);
		expect(new Set(paths).size).toBe(2);

		const report = await undoRun(app, WITH_LINK_NOTES, records);

		expect(report).toMatchObject({ linkNotesTrashed: 2, rowsRemoved: 1, notesTrashed: 1, untouched: [] });
		expect(app.trashed.filter((p) => p.startsWith("Links/"))).toEqual([...paths].reverse());
		expect(linkNotes(app)).toEqual([]);
	});

	it("undo summary is unchanged when no link note was created", async () => {
		const app = createFakeApp(FIXTURES);
		const records = await file(app, GITHUB, GITHUB_REPLIES);
		expect(records[0].linkNotePath).toBeUndefined();

		const report = await undoRun(app, SETTINGS, records);

		expect(report?.linkNotesTrashed).toBe(0);
		expect(noticeLog.at(-1)).toBe(
			"LinkVault: undone — 0 rows removed, 1 new notes moved to trash. Inbox notes the run trashed, not restored: 1."
		);
		const base: UndoReport = { rowsRemoved: 0, notesTrashed: 0, untouched: [], inboxTrashed: 0, linkNotesTrashed: 0 };
		expect(undoSummary(base)).toBe("LinkVault: undone — 0 rows removed, 0 new notes moved to trash.");
		expect(undoSummary({ ...base, linkNotesTrashed: 3 })).toBe(
			"LinkVault: undone — 0 rows removed, 0 new notes moved to trash. Link notes moved to trash: 3."
		);
	});
});

describe("planUndo", () => {
	const record: FilingRecord = {
		targetPath: "n.md",
		section: "A",
		row: "| x | [Link](u) | k |",
		createdNote: true,
		contentAfter: NOTE,
		inboxPath: "Inbox/i.md",
		inboxTrashed: false,
	};

	it("trashes an unchanged created note and strips only the row from an edited one", () => {
		expect(planUndo(record, NOTE)).toEqual({ kind: "trash-note" });
		expect(planUndo(record, `${NOTE}more`).kind).toBe("remove-row");
		expect(planUndo({ ...record, createdNote: false }, NOTE).kind).toBe("remove-row");
	});

	it("leaves an edited row alone, even in an edited created note", () => {
		const edited = NOTE.replace("| k |", "| changed |").replace("| k |", "| changed |");

		expect(planUndo(record, edited)).toMatchObject({ kind: "untouched" });
	});
});
