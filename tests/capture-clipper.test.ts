import { beforeEach, describe, expect, it } from "vitest";
import type { TFile } from "obsidian";
import { createFakeApp, loadFixtureVault } from "./fake-app";
import { resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import {
	clipperBlock,
	usableClipperSummary,
	withClipperBlock,
	MIN_DESCRIPTION_CHARS,
} from "../src/capture";
import { processInboxNote } from "../src/processor";
import { DEFAULT_SETTINGS } from "../src/settings";
import { truncate } from "../src/vault";

const TITLE = "Clipped Title";
const DESCRIPTION =
	"A clipped description that is comfortably longer than the eighty character key point limit.";
const NOTE_PATH = "Inbox/clip.md";
const SECTION = "AI Red-Teaming & Evaluation";
const SETTINGS = { ...DEFAULT_SETTINGS, provider: "ollama" as const };
const FIXTURES = loadFixtureVault();

function noteText(extra: string): string {
	return `---\ntitle: "${TITLE}"\nurl: https://example.com/clipped\n${extra}\n---\n\nBody text.\n`;
}

async function file(
	settings: typeof SETTINGS,
	text: string,
	replies: string[]
) {
	const app = createFakeApp({ ...FIXTURES, [NOTE_PATH]: text });
	const llm = scriptLLM(replies);
	const outcome = await processInboxNote(
		app,
		settings,
		app.vault.getAbstractFileByPath(NOTE_PATH) as TFile
	);
	return { app, llm, outcome };
}

beforeEach(resetNotices);

describe("clipper properties", () => {
	it("usable-description", () => {
		expect(usableClipperSummary({ title: TITLE, description: ` ${DESCRIPTION} ` })).toEqual({
			title: TITLE,
			description: DESCRIPTION,
		});
	});

	it("short-description", () => {
		const short = "x".repeat(MIN_DESCRIPTION_CHARS - 1);
		expect(usableClipperSummary({ title: TITLE, description: short })).toBeNull();
		expect(usableClipperSummary({ title: TITLE, description: ` ${short} ` })).toBeNull();
		expect(usableClipperSummary({ title: "", description: DESCRIPTION })).toBeNull();
	});

	it("equals-title", () => {
		const title = "A title long enough to pass the description minimum";
		expect(
			usableClipperSummary({ title, description: title.toUpperCase() })
		).toBeNull();
	});

	it("list-tags", () => {
		expect(clipperBlock({ site: "example.com", tags: ["a", "b"], highlights: ["h1", "h2"] })).toBe(
			"site: example.com\ntags: a, b\nhighlights: h1, h2\n\n"
		);
	});

	it("non-string-ignored", () => {
		expect(clipperBlock({ author: 7, published: new Date(0), tags: [1, "ok"], site: {} })).toBe(
			"tags: ok\n\n"
		);
		expect(usableClipperSummary({ title: TITLE, description: 1234567890123456 })).toBeNull();
		expect(clipperBlock(undefined)).toBe("");
	});

	it("truncation-includes-block", () => {
		const out = withClipperBlock({ site: "example.com" }, "b".repeat(100), 30);
		expect(out).toBe("site: example.com\n\n" + "b".repeat(11));
		expect(out).toHaveLength(30);
	});
});

describe("clipper properties in processInboxNote", () => {
	const filing = ["MATCH: AI-Security", `MATCH: ${SECTION}`];

	it("usable description skips the extract call", async () => {
		const { app, llm, outcome } = await file(
			{ ...SETTINGS, useClipperProperties: true },
			noteText(`description: "${DESCRIPTION}"`),
			filing
		);

		expect(outcome).toMatchObject({ kind: "filed", title: TITLE, section: SECTION });
		expect(llm.requests).toHaveLength(2);
		expect(app.readFile("Knowledge Base/AI-Security.md")).toContain(
			`| ${TITLE} | [Link](https://example.com/clipped) | ${truncate(DESCRIPTION, 80)} |`
		);
	});

	it("setting off still calls extract", async () => {
		const { llm } = await file(
			SETTINGS,
			noteText(`description: "${DESCRIPTION}"`),
			["{}", ...filing]
		);

		expect(llm.requests).toHaveLength(3);
	});

	it("setting on without a usable description calls extract with the block", async () => {
		const { llm } = await file(
			{ ...SETTINGS, useClipperProperties: true },
			noteText("description: short"),
			["{}", ...filing]
		);

		expect(llm.requests).toHaveLength(3);
		expect(llm.bodies()[0]).toContain("description: short");
	});
});
