import { beforeEach, describe, expect, it } from "vitest";
import type { App, TFile as VaultFile } from "obsidian";
import { createFakeApp, loadFixtureVault } from "./fake-app";
import { TFile, noticeLog, resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import { findLinkNoteByUrl } from "../src/link-notes/dedupe";
import { processLink } from "../src/processor";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";

const URL_A = "https://github.com/example-org/cluster-audit-lite";
const ON: LinkVaultSettings = { ...DEFAULT_SETTINGS, createLinkNotes: true };

// Frontmatter by path; values keep their YAML type, which the shared fake App cannot do.
function appWith(notes: Record<string, Record<string, unknown>>): App {
	const files = Object.keys(notes).map((path) => new TFile(path));
	return {
		vault: { getMarkdownFiles: () => files },
		metadataCache: { getFileCache: (f: TFile) => ({ frontmatter: notes[f.path] }) },
	} as unknown as App;
}

describe("findLinkNoteByUrl", () => {
	it("matches after normalizeUrl", () => {
		const app = appWith({
			"Links/2026-11-29 a.md": { url: "HTTPS://GitHub.com/example-org/cluster-audit-lite/", kb_note: "[[Cloud-Security]]" },
		});
		expect(findLinkNoteByUrl(app, ON, URL_A)).toBe("Cloud-Security");
		expect(findLinkNoteByUrl(app, ON, `${URL_A}-other`)).toBeNull();
	});

	it("names the wikilink target, or the note itself without kb_note", () => {
		const app = appWith({
			"Links/a.md": { url: URL_A, kb_note: "[[Cloud-Security|cloud]]" },
			"Links/b.md": { url: "https://b.example/x" },
		});
		expect(findLinkNoteByUrl(app, ON, URL_A)).toBe("Cloud-Security");
		expect(findLinkNoteByUrl(app, ON, "https://b.example/x")).toBe("b");
	});

	it("ignores notes outside folder", () => {
		const app = appWith({
			"Knowledge Base/a.md": { url: URL_A, kb_note: "[[Cloud-Security]]" },
			"Linksx/b.md": { url: URL_A, kb_note: "[[Cloud-Security]]" },
		});
		expect(findLinkNoteByUrl(app, ON, URL_A)).toBeNull();
	});

	it("ignores non-string url", () => {
		const app = appWith({
			"Links/a.md": { url: 5 },
			"Links/b.md": { url: ["https://b.example/x"] },
			"Links/c.md": {},
		});
		expect(findLinkNoteByUrl(app, ON, "5")).toBeNull();
		expect(findLinkNoteByUrl(app, ON, "https://b.example/x")).toBeNull();
	});

	it("is inactive while link notes are off or the url is empty", () => {
		const app = appWith({ "Links/a.md": { url: URL_A } });
		expect(findLinkNoteByUrl(app, DEFAULT_SETTINGS, URL_A)).toBeNull();
		expect(findLinkNoteByUrl(app, ON, "")).toBeNull();
	});
});

describe("processLink duplicate check by link note", () => {
	const FIXTURES = loadFixtureVault();
	const INBOX = "Inbox/02-github-repo.md";
	const TARGET = "Knowledge Base/Cloud-Security.md";
	const EXTRACT = JSON.stringify({ title: "cluster-audit-lite", keypoints: "Go auditor", kind: "tool", domain: "k8s" });
	const MATCH = "MATCH: Cloud-Security";
	const SECTION = "MATCH: Clusters & Containers";

	beforeEach(resetNotices);

	it("a second run names the link note's kb_note; deleting it falls back to the table scan", async () => {
		const app = createFakeApp(FIXTURES);
		Object.assign(app.vault, { createFolder: () => Promise.resolve() });
		app.setActive(INBOX);
		const settings = { ...ON, provider: "ollama" as const, afterProcessing: "keep" as const };

		scriptLLM([EXTRACT, MATCH, SECTION]);
		await processLink(app, settings);
		const filed = app.listFiles();
		const linkPath = filed.find((p) => p.startsWith("Links/")) ?? "";
		expect(linkPath).not.toBe("");
		const kbBytes = app.readFile(TARGET);

		// Point the link note elsewhere so the two duplicate sources name different notes.
		const linkFile = app.vault.getAbstractFileByPath(linkPath) as VaultFile;
		await app.vault.modify(linkFile, app.readFile(linkPath).replace("[[Cloud-Security]]", "[[Moved-Note]]"));

		resetNotices();
		const llm = scriptLLM([EXTRACT, MATCH]);
		await processLink(app, settings);
		expect(noticeLog.join("\n")).toContain("already filed in Moved-Note");
		expect(app.readFile(TARGET)).toBe(kbBytes);
		expect(app.listFiles()).toEqual(filed);
		expect(llm.requests).toHaveLength(2);

		await app.fileManager.trashFile(linkFile);
		resetNotices();
		scriptLLM([EXTRACT, MATCH]);
		await processLink(app, settings);
		expect(noticeLog.join("\n")).toContain("already filed in Cloud-Security");
		expect(app.readFile(TARGET)).toBe(kbBytes);
	});
});
