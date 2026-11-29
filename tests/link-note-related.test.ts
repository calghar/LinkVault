import { describe, expect, it } from "vitest";
import type { CachedMetadata, TFile } from "obsidian";
import { createFakeApp, loadFixtureVault, type FakeApp } from "./fake-app";
import { scriptLLM } from "./scripted-llm";
import {
	MAX_RELATED, RELATED_BEGIN, RELATED_END, scoreRelated, type RelatedCandidate,
} from "../src/link-notes/related";
import { processLink } from "../src/processor";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";

const target = { tags: ["k8s", "go"], kbNote: "Cloud-Security" };
const cand = (name: string, tags: string[], kbNote = "Other", dateSaved = "2026-11-01"): RelatedCandidate => ({
	path: `Links/${name}.md`, tags, kbNote, dateSaved,
});
const names = (list: RelatedCandidate[]) => list.map((c) => c.path.slice(6, -3));

describe("scoreRelated", () => {
	it("zero score excluded", () => {
		expect(names(scoreRelated(target, [cand("none", ["rust"]), cand("tag", ["k8s"]), cand("empty", [], "")]))).toEqual(["tag"]);
	});

	it("max 5", () => {
		const many = Array.from({ length: 8 }, (_, i) => cand(`n${i}`, ["k8s"]));
		expect(MAX_RELATED).toBe(5);
		expect(scoreRelated(target, many)).toHaveLength(5);
	});

	it("scores shared tags plus one for the same KB note", () => {
		const out = scoreRelated(target, [
			cand("one", ["k8s"]), cand("two", ["k8s", "go"]), cand("both", ["k8s", "go"], "Cloud-Security"), cand("kb", [], "Cloud-Security"),
		]);
		expect(names(out)).toEqual(["both", "two", "kb", "one"]);
	});

	it("tie order date then path", () => {
		const out = scoreRelated(target, [
			cand("b", ["k8s"], "Other", "2026-11-02"), cand("z", ["k8s"], "Other", "2026-11-03"),
			cand("a", ["k8s"], "Other", "2026-11-02"), cand("old", ["k8s"], "Other", "2026-10-01"),
		]);
		expect(names(out)).toEqual(["z", "a", "b", "old"]);
	});
});

describe("processLink related links", () => {
	const INBOX = "Inbox/02-github-repo.md";
	const KB = "Knowledge Base/Cloud-Security.md";
	const note = (day: string, tags: string, kb: string) =>
		`---\ntags: ${tags}\ndate_saved: 2026-11-${day}\nkb_note: "[[${kb}]]"\n---\nbody\n`;
	const SEEDED: Record<string, string> = {
		...loadFixtureVault(),
		"Links/2026-11-01 tag.md": note("01", '["clusters"]', "Other"),
		"Links/2026-11-02 kb.md": note("02", "[]", "Cloud-Security"),
		"Links/2026-11-03 none.md": note("03", '["zzz"]', "Other"),
	};
	const REPLIES = [
		JSON.stringify({ title: "cluster-audit-lite", keypoints: "Go auditor", kind: "tool", domain: "kubernetes" }),
		"MATCH: Cloud-Security", "MATCH: Clusters & Containers", JSON.stringify({ summary: "A Go auditor." }),
	];

	async function run(overrides: Partial<LinkVaultSettings>): Promise<FakeApp> {
		const app = createFakeApp(SEEDED);
		const original = app.metadataCache.getFileCache.bind(app.metadataCache);
		Object.assign(app.vault, { createFolder: () => Promise.resolve() });
		Object.assign(app.metadataCache, {
			getFileCache: (f: TFile) => {
				const cache = original(f);
				const tags = cache?.frontmatter?.tags as unknown;
				if (f.path === KB) return { frontmatter: { tags: ["clusters"] } } as unknown as CachedMetadata;
				return f.path.startsWith("Links/") && typeof tags === "string"
					? ({ frontmatter: { ...cache?.frontmatter, tags: JSON.parse(tags) } } as unknown as CachedMetadata)
					: cache;
			},
		});
		app.setActive(INBOX);
		scriptLLM(REPLIES);
		await processLink(app, {
			...DEFAULT_SETTINGS, provider: "ollama", afterProcessing: "keep", createLinkNotes: true, ...overrides,
		});
		return app;
	}
	const added = (app: FakeApp) => app.readFile(app.listFiles().find((p) => p.startsWith("Links/") && !(p in SEEDED)) ?? "");

	it("with the setting off the link note is unchanged and no other file differs", async () => {
		const off = await run({});
		const on = await run({ relatedLinks: true });
		expect(added(off)).not.toContain(RELATED_BEGIN);
		expect(added(on).startsWith(`${added(off)}\n${RELATED_BEGIN}\n`)).toBe(true);
		expect(added(on).endsWith(`\n${RELATED_END}\n`)).toBe(true);
		for (const p of Object.keys(SEEDED)) expect(on.readFile(p)).toBe(off.readFile(p));
	});

	it("with the setting on only link notes sharing a tag or kb_note appear, best first", async () => {
		const text = added(await run({ relatedLinks: true, linkNoteTags: "inherit" }));
		expect(text.slice(text.indexOf(RELATED_BEGIN))).toContain("- [[2026-11-02 kb]]\n- [[2026-11-01 tag]]\n");
		expect(text).not.toContain("none]]");
	});
});
