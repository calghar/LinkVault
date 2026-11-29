import { beforeEach, describe, expect, it } from "vitest";
import type { CachedMetadata, TFile } from "obsidian";
import { createFakeApp, loadFixtureVault, type FakeApp } from "./fake-app";
import { resetNotices } from "./obsidian.stub";
import { scriptLLM, type ScriptedLLM } from "./scripted-llm";
import { buildLinkNoteContent, type LinkNoteFields } from "../src/link-notes/note";
import {
	buildTagVocabulary,
	filterToVocabulary,
	inheritTags,
	normaliseTag,
	pickTags,
} from "../src/link-notes/tags";
import { processLink } from "../src/processor";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";

function cache(frontmatter: Record<string, unknown> | undefined, ...inline: string[]): CachedMetadata {
	return { frontmatter, tags: inline.map((tag) => ({ tag })) } as unknown as CachedMetadata;
}

describe("normaliseTag", () => {
	it("strips # and lowercases", () => {
		expect(normaliseTag("#Cloud-Security")).toBe("cloud-security");
		expect(normaliseTag("  ##K8s ")).toBe("k8s");
	});

	it("keeps nested a/b", () => {
		expect(normaliseTag("#Security/K8s")).toBe("security/k8s");
	});
});

describe("filterToVocabulary", () => {
	it("drops off-list", () => {
		expect(filterToVocabulary(["#K8s", "made-up", "k8s", "go"], ["go", "k8s"])).toEqual(["k8s", "go"]);
	});
});

describe("inheritTags", () => {
	it("inherit reads frontmatter and inline", () => {
		const fm = { tags: ["Cloud-Security", "#k8s"], tag: "solo, other" };
		expect(inheritTags(cache(fm, "#k8s", "#Inline/Deep"))).toEqual([
			"cloud-security", "k8s", "solo", "other", "inline/deep",
		]);
		expect(inheritTags(cache(undefined))).toEqual([]);
		expect(inheritTags(null)).toEqual([]);
	});
});

describe("buildTagVocabulary", () => {
	it("vocabulary sorted by count", () => {
		const caches = [
			cache({ tags: ["go", "k8s"] }),
			cache(undefined, "#k8s", "#K8s", "#rust"),
			cache({ tags: ["k8s", "go"] }),
			null,
		];
		expect(buildTagVocabulary(caches)).toEqual(["k8s", "go", "rust"]);
	});
});

describe("pickTags", () => {
	const vocabulary = ["k8s", "go", "rust", "iam", "nested/tag"];

	it("parses JSON array and comma string", () => {
		expect(pickTags('Sure: ["K8s", "#go"]', vocabulary)).toEqual(["k8s", "go"]);
		expect(pickTags("k8s, #Rust,\nnested/tag", vocabulary)).toEqual(["k8s", "rust", "nested/tag"]);
		expect(pickTags("[k8s, go]", vocabulary)).toEqual(["k8s", "go"]);
		expect(pickTags("[]", vocabulary)).toEqual([]);
	});

	it("caps at 3", () => {
		expect(pickTags('["k8s","go","rust","iam"]', vocabulary)).toEqual(["k8s", "go", "rust"]);
		expect(pickTags('["k8s","go","rust","iam"]', vocabulary, 1)).toEqual(["k8s"]);
	});

	it("off-list pick dropped", () => {
		expect(pickTags('["k8s","made-up","iam"]', vocabulary)).toEqual(["k8s", "iam"]);
		expect(pickTags("nothing fits", vocabulary)).toEqual([]);
	});
});

describe("buildLinkNoteContent tags", () => {
	const fields: LinkNoteFields = {
		url: "https://a.b", title: "t", summary: "s", why: "", kind: "k", field: "f",
		kbNote: "N", dateSaved: "2026-11-29",
	};

	it("writes an empty list when absent and JSON quoted tags otherwise", () => {
		expect(buildLinkNoteContent(fields)).toContain("\ntags: []\n");
		expect(buildLinkNoteContent({ ...fields, tags: ["k8s", "a/b"] })).toContain('\ntags: ["k8s","a/b"]\n');
	});
});

describe("processLink tag mode", () => {
	const FILES = loadFixtureVault();
	const INBOX = "Inbox/02-github-repo.md";
	const TARGET = "Knowledge Base/Cloud-Security.md";
	const REPLIES = [
		JSON.stringify({ title: "cluster-audit-lite", keypoints: "Go auditor", kind: "tool", domain: "kubernetes" }),
		"MATCH: Cloud-Security",
		"MATCH: Clusters & Containers",
		JSON.stringify({ summary: "A Go auditor for cluster configuration." }),
	];

	let llm: ScriptedLLM;

	async function run(overrides: Partial<LinkVaultSettings>, tagReply?: string): Promise<FakeApp> {
		const app = createFakeApp(FILES);
		const original = app.metadataCache.getFileCache.bind(app.metadataCache);
		Object.assign(app.vault, { createFolder: () => Promise.resolve() });
		Object.assign(app.metadataCache, {
			getFileCache: (f: TFile) =>
				f.path === TARGET
					? cache({ tags: ["cloud-security", "Clusters"] }, "#containers", "#iam")
					: original(f),
		});
		app.setActive(INBOX);
		llm = scriptLLM(tagReply === undefined ? REPLIES : [...REPLIES, tagReply]);
		await processLink(app, {
			...DEFAULT_SETTINGS, provider: "ollama", afterProcessing: "keep", createLinkNotes: true, ...overrides,
		});
		return app;
	}

	const linkNote = (app: FakeApp) =>
		app.readFile(app.listFiles().find((p) => p.startsWith("Links/")) ?? "");

	beforeEach(resetNotices);

	it("inherit copies the destination note's tags and the KB note changes only by the row", async () => {
		const off = await run({});
		const on = await run({ linkNoteTags: "inherit" });
		expect(linkNote(off)).toContain("\ntags: []\n");
		expect(linkNote(on)).toContain('\ntags: ["cloud-security","clusters","containers","iam"]\n');
		expect(on.readFile(TARGET)).toBe(off.readFile(TARGET));

		const before = FILES[TARGET].split("\n");
		const after = on.readFile(TARGET).split("\n");
		expect(after.filter((l) => !before.includes(l))).toHaveLength(1);
	});

	it("llm makes one extra call; off and inherit make none", async () => {
		await run({});
		const base = llm.requests.length;
		await run({ linkNoteTags: "inherit" });
		expect(llm.requests).toHaveLength(base);

		const app = await run(
			{ linkNoteTags: "llm" },
			'["clusters","made-up","iam","containers","cloud-security"]'
		);
		expect(llm.requests).toHaveLength(base + 1);
		expect(llm.bodies()[base]).toContain("cloud-security");
		expect(linkNote(app)).toContain('\ntags: ["clusters","iam","containers"]\n');
	});

	it("llm failure leaves the link note untagged", async () => {
		const app = await run({ linkNoteTags: "llm" });
		expect(linkNote(app)).toContain("\ntags: []\n");
	});
});
