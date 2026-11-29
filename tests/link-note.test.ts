import { beforeEach, describe, expect, it } from "vitest";
import type { TFile } from "obsidian";
import { createFakeApp, loadFixtureVault, type FakeApp } from "./fake-app";
import { noticeLog, resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import {
	buildLinkNoteContent,
	freeLinkNotePath,
	linkNoteFileName,
	type LinkNoteFields,
} from "../src/link-notes/note";
import { processLink } from "../src/processor";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";
import type { FilingRecord } from "../src/undo";

const DATE = "2026-11-29";
const FIELDS: LinkNoteFields = {
	url: "https://github.com/example-org/cluster-audit-lite",
	title: "cluster-audit-lite",
	summary: "Go RBAC and pod-security auditor",
	why: "compare with kubescape",
	kind: "tool",
	field: "kubernetes",
	kbNote: "Cloud-Security",
	dateSaved: DATE,
};

describe("linkNoteFileName", () => {
	it("strips forbidden chars", () => {
		expect(linkNoteFileName(DATE, 'a\\b/c:d*e?f"g<h>i|j#k^l[m]n')).toBe(`${DATE} abcdefghijklmn.md`);
		expect(linkNoteFileName(DATE, "  two \n  words ")).toBe(`${DATE} two words.md`);
	});

	it("cuts on word boundary at 60", () => {
		const title = "Kubernetes RBAC auditing with wildcard verbs and privileged pod detection";
		expect(linkNoteFileName(DATE, title)).toBe(
			`${DATE} Kubernetes RBAC auditing with wildcard verbs and privileged.md`
		);
		expect(linkNoteFileName(DATE, "x".repeat(80))).toBe(`${DATE} ${"x".repeat(60)}.md`);
	});

	it("empty title becomes link", () => {
		expect(linkNoteFileName(DATE, "")).toBe(`${DATE} link.md`);
		expect(linkNoteFileName(DATE, "?/:")).toBe(`${DATE} link.md`);
	});
});

describe("freeLinkNotePath", () => {
	const name = `${DATE} Saved.md`;
	const suffixed = (upTo: number) =>
		Array.from({ length: upTo - 1 }, (_, i) => `Links/${DATE} Saved ${i + 2}.md`);

	it("suffix 2 on case-insensitive clash", () => {
		expect(freeLinkNotePath("Links", name, [])).toBe(`Links/${name}`);
		expect(freeLinkNotePath("Links", name, [`links/${DATE} SAVED.md`])).toBe(
			`Links/${DATE} Saved 2.md`
		);
		expect(freeLinkNotePath("Links", name, [`Links/${name}`, ...suffixed(2)])).toBe(
			`Links/${DATE} Saved 3.md`
		);
	});

	it("gives up after 99", () => {
		expect(freeLinkNotePath("Links", name, [`Links/${name}`, ...suffixed(98)])).toBe(
			`Links/${DATE} Saved 99.md`
		);
		expect(freeLinkNotePath("Links", name, [`Links/${name}`, ...suffixed(99)])).toBeNull();
	});
});

describe("buildLinkNoteContent", () => {
	it("kb_note is a quoted wikilink", () => {
		expect(buildLinkNoteContent(FIELDS)).toContain('\nkb_note: "[[Cloud-Security]]"\n');
	});

	it("title with colon and quote round-trips as JSON string", () => {
		const title = 'Re: "quoted" # thing [[x]]';
		const text = buildLinkNoteContent({ ...FIELDS, title });
		const line = text.split("\n").find((l) => l.startsWith("title: ")) ?? "";
		expect(JSON.parse(line.slice("title: ".length))).toBe(title);
	});

	it("writes every property, leaves out an empty why, and ends with the source link", () => {
		const keys = (text: string) => text.split("---")[1].match(/^[a-z_]+(?=:)/gm);
		expect(keys(buildLinkNoteContent(FIELDS))).toEqual([
			"url", "title", "summary", "why", "kind", "field", "tags", "status", "date_saved", "kb_note",
		]);
		expect(keys(buildLinkNoteContent({ ...FIELDS, why: "" }))).not.toContain("why");
		expect(buildLinkNoteContent({ ...FIELDS, url: "https://a.b/x)y" })).toMatch(
			/\n\[Source\]\(https:\/\/a\.b\/x%29y\)\n$/
		);
	});
});

describe("processLink with link notes", () => {
	const FIXTURES = loadFixtureVault();
	const INBOX = "Inbox/02-github-repo.md";
	const TARGET = "Knowledge Base/Cloud-Security.md";
	const REPLIES = [
		JSON.stringify({ title: FIELDS.title, keypoints: FIELDS.summary, kind: "tool", domain: "kubernetes" }),
		"MATCH: Cloud-Security",
		"MATCH: Clusters & Containers",
	];
	const files = {
		...FIXTURES,
		[INBOX]: FIXTURES[INBOX].replace("tags: [clippings]", 'tags: [clippings]\nwhy: "compare with kubescape"'),
	};

	async function run(
		overrides: Partial<LinkVaultSettings>,
		createFolder?: () => Promise<void>,
		records: FilingRecord[] = []
	) {
		const app: FakeApp = createFakeApp(files);
		Object.assign(app.vault, { createFolder: createFolder ?? (() => Promise.resolve()) });
		app.setActive(INBOX);
		scriptLLM(REPLIES);
		await processLink(app, { ...DEFAULT_SETTINGS, provider: "ollama", ...overrides }, (r) =>
			void records.push(r)
		);
		return app;
	}

	beforeEach(resetNotices);

	it("off writes no link note; on writes one with the same KB bytes", async () => {
		const off = await run({ afterProcessing: "keep" });
		expect(off.listFiles()).toEqual(Object.keys(files).sort());

		const on = await run({ afterProcessing: "keep", createLinkNotes: true });
		const created = on.listFiles().filter((p) => !(p in files) && p.endsWith(".md"));
		expect(created).toHaveLength(1);
		expect(created[0]).toMatch(/^Links\/\d{4}-\d{2}-\d{2} cluster-audit-lite\.md$/);
		expect(on.readFile(TARGET)).toBe(off.readFile(TARGET));

		const note = on.readFile(created[0]);
		for (const line of [
			`url: ${JSON.stringify(FIELDS.url)}`,
			'title: "cluster-audit-lite"',
			`summary: ${JSON.stringify(FIELDS.summary)}`,
			'why: "compare with kubescape"',
			'kind: "tool"',
			'field: "kubernetes"',
			"tags: []",
			"status: unread",
			'kb_note: "[[Cloud-Security]]"',
		]) {
			expect(note).toContain(`\n${line}\n`);
		}
		expect(note).toMatch(/\ndate_saved: \d{4}-\d{2}-\d{2}\n/);
	});

	it("a failed link note keeps the row and the Inbox note despite trash", async () => {
		const app = await run(
			{ afterProcessing: "trash", createLinkNotes: true },
			() => Promise.reject(new Error("disk full"))
		);
		expect(app.readFile(TARGET)).toContain(`| ${FIELDS.title} | [Link](${FIELDS.url}) |`);
		expect(app.trashed).toEqual([]);
		expect(app.listFiles()).toEqual(Object.keys(files).sort());
		expect(noticeLog.join("\n")).toContain("02-github-repo");
	});

	it("an invalid folder creates no link note and keeps the Inbox note", async () => {
		const app = await run({ afterProcessing: "trash", createLinkNotes: true, linkNotesFolder: "Inbox/Links" });
		expect(app.trashed).toEqual([]);
		expect(app.listFiles()).toEqual(Object.keys(files).sort());
	});

	it("record carries the link note path and mtime when it was created", async () => {
		const records: FilingRecord[] = [];
		const app = await run({ afterProcessing: "trash", createLinkNotes: true }, undefined, records);

		const created = app.listFiles().filter((p) => !(p in files) && p.endsWith(".md"));
		const note = app.vault.getAbstractFileByPath(created[0]) as TFile;
		expect(records).toHaveLength(1);
		expect(records[0]).toMatchObject({ linkNotePath: created[0], linkNoteMtime: note.stat.mtime, inboxTrashed: true });
		expect(typeof records[0].linkNoteMtime).toBe("number");
	});

	it("record marks the inbox note kept when the link note failed", async () => {
		const records: FilingRecord[] = [];
		const app = await run(
			{ afterProcessing: "trash", createLinkNotes: true },
			() => Promise.reject(new Error("disk full")),
			records
		);

		expect(app.trashed).toEqual([]);
		expect(records).toHaveLength(1);
		expect(records[0].inboxTrashed).toBe(false);
		expect(records[0].linkNotePath).toBeUndefined();
		expect(records[0].linkNoteMtime).toBeUndefined();
	});
});
