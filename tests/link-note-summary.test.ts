import { beforeEach, describe, expect, it } from "vitest";
import { createFakeApp, loadFixtureVault } from "./fake-app";
import { resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import { SUMMARY_MAX_CHARS, inboxWhy, parseSummary } from "../src/link-notes/summary";
import { extractJSON, processLink } from "../src/processor";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";

const KEYPOINTS = "Go RBAC and pod-security auditor";

describe("parseSummary", () => {
	it("caps at 500", () => {
		expect(parseSummary({ summary: "x".repeat(900) }, KEYPOINTS)).toHaveLength(SUMMARY_MAX_CHARS);
		const exact = "y".repeat(SUMMARY_MAX_CHARS);
		expect(parseSummary({ summary: exact }, KEYPOINTS)).toBe(exact);
		expect(parseSummary({ summary: "two\n  lines" }, KEYPOINTS)).toBe("two lines");
	});

	it("falls back to keypoints on bad JSON", () => {
		for (const raw of ["not json", "{broken: json}", '{"other": "x"}', '{"summary": "  "}']) {
			expect(parseSummary(extractJSON(raw), KEYPOINTS)).toBe(KEYPOINTS);
		}
		expect(parseSummary(extractJSON('{"summary": "A good one."}'), KEYPOINTS)).toBe("A good one.");
	});
});

describe("inboxWhy", () => {
	it("why copied verbatim", () => {
		const why = '  compare with "kubescape": see [[Notes]] # later ';
		expect(inboxWhy({ why })).toBe(why);
	});

	it("why absent when blank", () => {
		for (const fm of [undefined, {}, { why: "" }, { why: " \n\t" }, { why: 5 }, { why: ["a"] }]) {
			expect(inboxWhy(fm)).toBe("");
		}
	});
});

describe("processLink summary", () => {
	const FIXTURES = loadFixtureVault();
	const INBOX = "Inbox/02-github-repo.md";
	const WHY = "compare with kubescape: see [[Notes]] # later";
	const MODEL_SUMMARY = "Audits cluster RBAC roles and flags wildcard verbs.";
	const REPLIES = [
		JSON.stringify({ title: "cluster-audit-lite", keypoints: KEYPOINTS, kind: "tool", domain: "kubernetes" }),
		"MATCH: Cloud-Security",
		"MATCH: Clusters & Containers",
	];

	async function run(inboxWhyLine: string, settings: Partial<LinkVaultSettings>, extra: string[]) {
		const files = {
			...FIXTURES,
			[INBOX]: FIXTURES[INBOX].replace("tags: [clippings]", `tags: [clippings]${inboxWhyLine}`),
		};
		const app = createFakeApp(files);
		Object.assign(app.vault, { createFolder: () => Promise.resolve() });
		app.setActive(INBOX);
		const llm = scriptLLM([...REPLIES, ...extra]);
		await processLink(app, {
			...DEFAULT_SETTINGS,
			provider: "ollama",
			afterProcessing: "keep",
			...settings,
		});
		const path = app.listFiles().find((p) => p.startsWith("Links/"));
		return { llm, note: path === undefined ? null : app.readFile(path), app };
	}

	beforeEach(resetNotices);

	it("off path makes zero extra provider calls", async () => {
		const { llm, note } = await run("", {}, []);
		expect(llm.requests).toHaveLength(REPLIES.length);
		expect(note).toBeNull();
	});

	it("on makes one extra call; the note carries the model summary and the why verbatim", async () => {
		const { llm, note, app } = await run(
			`\nwhy: "${WHY}"`,
			{ createLinkNotes: true, linkNoteSummaryPrompt: "Why {{why}} / {{title}} / {{keypoints}} / {{content}}" },
			[JSON.stringify({ summary: MODEL_SUMMARY })]
		);
		expect(llm.requests).toHaveLength(REPLIES.length + 1);
		const { prompt } = JSON.parse(llm.bodies()[REPLIES.length]) as { prompt: string };
		expect(prompt.startsWith(`Why ${WHY} / cluster-audit-lite / ${KEYPOINTS} / ---`)).toBe(true);
		expect(prompt).toContain("Lightweight cluster RBAC");
		expect(note).toContain(`\nsummary: ${JSON.stringify(MODEL_SUMMARY)}\n`);
		expect(note).toContain(`\nwhy: ${JSON.stringify(WHY)}\n`);
		expect(app.readFile("Knowledge Base/Cloud-Security.md")).toContain(`| ${KEYPOINTS} |`);
	});

	it("default prompt asks for JSON with the cap; a blank why leaves the property out", async () => {
		const { llm, note } = await run("", { createLinkNotes: true }, [JSON.stringify({ summary: MODEL_SUMMARY })]);
		expect(llm.bodies()[REPLIES.length]).toContain(`at most ${SUMMARY_MAX_CHARS} characters`);
		expect(note).not.toContain("\nwhy:");
	});

	it("a prose reply falls back to the key points", async () => {
		const { note } = await run("", { createLinkNotes: true }, ["It audits RBAC."]);
		expect(note).toContain(`\nsummary: ${JSON.stringify(KEYPOINTS)}\n`);
	});
});
