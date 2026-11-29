import { beforeEach, describe, expect, it } from "vitest";
import type { TFile } from "obsidian";
import { createFakeApp, loadFixtureVault } from "./fake-app";
import { resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import { processInboxNote } from "../src/processor";
import { DEFAULT_SETTINGS } from "../src/settings";
import { resolveKind } from "../src/url-kind";

const small = (url: string, modelKind = "blog post"): string =>
	resolveKind("small", url, modelKind);

describe("resolveKind", () => {
	it("arxiv abs and pdf are paper", () => {
		expect(small("https://arxiv.org/abs/2401.00001")).toBe("paper");
		expect(small("https://arxiv.org/pdf/2401.00001")).toBe("paper");
		expect(small("https://arxiv.org/list/cs.AI/recent")).toBe("blog post");
	});

	it("github owner/repo is repo, github.com/orgs is not", () => {
		expect(small("https://github.com/obsidianmd/obsidian-api")).toBe("repo");
		expect(small("https://github.com/obsidianmd/obsidian-api/issues/1")).toBe("repo");
		expect(small("https://github.com/orgs/obsidianmd/people")).toBe("blog post");
		expect(small("https://github.com/obsidianmd")).toBe("blog post");
		expect(small("https://github.com/")).toBe("blog post");
	});

	it("youtu.be is video", () => {
		expect(small("https://youtu.be/dQw4w9WgXcQ")).toBe("video");
		expect(small("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("video");
		expect(small("https://youtu.be/")).toBe("blog post");
	});

	it("unknown host gives null", () => {
		expect(small("https://example.com/post")).toBe("blog post");
		expect(small("")).toBe("blog post");
		expect(small("not a url")).toBe("blog post");
	});

	it("non-small profile keeps the model kind", () => {
		expect(resolveKind("standard", "https://arxiv.org/abs/2401.00001", "tool")).toBe("tool");
	});
});

const detect = (url: string, modelKind = "blog post"): string =>
	resolveKind("standard", url, modelKind, true);

describe("resolveKind with detectUrlKinds", () => {
	it("standard with detectUrlKinds on overrides", () => {
		expect(detect("https://arxiv.org/abs/2401.00001", "tool")).toBe("paper");
		expect(detect("https://github.com/obsidianmd/obsidian-api")).toBe("repo");
	});

	it("standard with detectUrlKinds off keeps model kind", () => {
		expect(resolveKind("standard", "https://arxiv.org/abs/2401.00001", "tool", false)).toBe("tool");
		expect(resolveKind("standard", "https://arxiv.org/abs/2401.00001", "tool")).toBe("tool");
	});

	it("youtube-watch", () => {
		expect(detect("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("video");
		expect(detect("https://m.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("video");
		expect(detect("https://www.youtube.com/@channel")).toBe("blog post");
	});

	it("pdf-path", () => {
		expect(detect("https://example.com/files/paper.PDF")).toBe("pdf");
		expect(resolveKind("small", "https://example.com/files/paper.pdf", "blog post")).toBe("pdf");
		expect(detect("https://arxiv.org/pdf/2401.00001")).toBe("paper");
		expect(detect("https://example.com/download?file=paper.pdf")).toBe("blog post");
	});

	it("empty-url", () => {
		expect(detect("")).toBe("blog post");
		expect(detect("not a url")).toBe("blog post");
	});
});

describe("detectUrlKinds in processInboxNote", () => {
	const ARXIV = "Inbox/01-arxiv-paper.md";
	const EXTRACT = JSON.stringify({ title: "T", keypoints: "kp", kind: "blog post", domain: "ai security" });

	async function matchPrompt(detectUrlKinds: boolean): Promise<string> {
		const app = createFakeApp(loadFixtureVault());
		const llm = scriptLLM([EXTRACT, "MATCH: AI-Security", "NONE"]);
		const settings = { ...DEFAULT_SETTINGS, provider: "ollama" as const, detectUrlKinds };
		await processInboxNote(app, settings, app.vault.getAbstractFileByPath(ARXIV) as TFile);
		return llm.bodies()[1];
	}

	beforeEach(resetNotices);

	it("routing summary carries the URL kind only when on", async () => {
		expect(await matchPrompt(true)).toContain("[paper, ai security]");
		const off = await matchPrompt(false);
		expect(off).toContain("[blog post, ai security]");
		expect(off).not.toContain("[paper,");
	});
});
