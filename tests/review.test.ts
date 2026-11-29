import { beforeEach, describe, expect, it } from "vitest";
import type { TFile } from "obsidian";
import { createFakeApp, loadFixtureVault } from "./fake-app";
import { resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import { processInboxNote } from "../src/processor";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";
import {
	appendReviewLine,
	formatReviewLine,
	reviewDate,
	reviewNotePathOf,
	reviewPathAllowed,
} from "../src/review";

const FIXTURES = loadFixtureVault();
const GITHUB = "Inbox/02-github-repo.md";
const THIN = "Inbox/05-thin-clip.md";
const SEEN = "Inbox/06-seen-before.md";
const SEEN_NOTE =
	'---\ntitle: "Seen before"\nurl: https://example.com/injection-survey/\n---\n\nBody.\n';
const REVIEW = "Review.md";
const EXTRACT = JSON.stringify({ title: "Cluster audit", keypoints: "kp", kind: "tool", domain: "k8s" });
const URL = "https://github.com/example-org/cluster-audit-lite";
const DATE = "\\d{4}-\\d{2}-\\d{2}";

async function run(replies: string[], overrides: Partial<LinkVaultSettings>, active = GITHUB) {
	const app = createFakeApp({ ...FIXTURES, [SEEN]: SEEN_NOTE });
	const llm = scriptLLM(replies);
	const settings = { ...DEFAULT_SETTINGS, provider: "ollama" as const, ...overrides };
	const outcome = await processInboxNote(app, settings, app.vault.getAbstractFileByPath(active) as TFile);
	const review = app.listFiles().includes(REVIEW) ? app.readFile(REVIEW) : null;
	return { app, llm, outcome, review };
}

beforeEach(resetNotices);

describe("review line", () => {
	it("format-line", () => {
		const line = formatReviewLine({
			date: "2026-11-29",
			link: "Tools-Resources#Talks & Videos",
			title: "Cluster\naudit",
			url: URL,
			reason: "bare-name match",
		});
		expect(line).toBe(`- [ ] 2026-11-29 [[Tools-Resources#Talks & Videos]] "Cluster audit" <${URL}> — bare-name match`);
		expect(formatReviewLine({ date: "2026-11-29", link: "Inbox/a", title: "t", url: "", reason: "r" })).toBe(
			'- [ ] 2026-11-29 [[Inbox/a]] "t" — r'
		);
		expect(reviewDate(new Date(2026, 0, 5))).toBe("2026-01-05");
	});

	it("append-keeps-existing", async () => {
		const existing = "# Review\n\n- [x] 2026-01-01 [[A#B]] \"old\" — done";
		const app = createFakeApp({ [REVIEW]: existing });
		await appendReviewLine(app, REVIEW, "- [ ] new");
		await appendReviewLine(app, REVIEW, "- [ ] newer");
		expect(app.readFile(REVIEW)).toBe(`${existing}\n- [ ] new\n- [ ] newer\n`);
	});

	it("create-if-absent", async () => {
		const app = createFakeApp({});
		await appendReviewLine(app, REVIEW, "- [ ] first");
		expect(app.readFile(REVIEW)).toBe("- [ ] first\n");
		await appendReviewLine(app, "Lists/Review.md", "- [ ] nested");
		expect(app.readFile("Lists/Review.md")).toBe("- [ ] nested\n");
	});

	it("path-inside-kb-rejected", () => {
		const allowed = (path: string) => reviewPathAllowed(path, "Knowledge Base", "Inbox");
		expect(allowed("Knowledge Base/Review.md")).toBe(false);
		expect(allowed("knowledge base/sub/Review.md")).toBe(false);
		expect(allowed("Inbox/Review.md")).toBe(false);
		expect(allowed("/Inbox//Review.md")).toBe(false);
		expect(allowed("Review.md")).toBe(true);
		expect(allowed("Inbox Review.md")).toBe(true);
		expect(allowed("")).toBe(true);
	});

	it("empty or mistyped path reads as off", () => {
		expect(DEFAULT_SETTINGS.reviewNotePath).toBe("");
		expect(reviewNotePathOf({ ...DEFAULT_SETTINGS, reviewNotePath: 5 as unknown as string })).toBe("");
	});
});

describe("review recording in processInboxNote", () => {
	it("bare-name match writes one line", async () => {
		const { review, outcome } = await run([EXTRACT, "Tools-Resources", "MATCH: Talks & Videos"], {
			reviewNotePath: REVIEW,
		});
		expect(outcome.kind).toBe("filed");
		expect(review).toMatch(
			new RegExp(`^- \\[ \\] ${DATE} \\[\\[Tools-Resources#Talks & Videos\\]\\] "Cluster audit" <${URL}> — bare-name match\\n$`)
		);
	});

	it("section fallback writes one line", async () => {
		const { review } = await run([EXTRACT, "MATCH: Tools-Resources", "NONE"], { reviewNotePath: REVIEW });
		expect(review).toMatch(new RegExp(`\\[\\[Tools-Resources#Open-Source Tools\\]\\] "Cluster audit" <${URL}> — no clear section\\n$`));
		expect(review?.trimEnd().split("\n")).toHaveLength(1);
	});

	it("missing rule section writes one line with the rule reason", async () => {
		const { review } = await run([EXTRACT, "MATCH: Talks & Videos"], {
			reviewNotePath: REVIEW,
			routingRules: "github.com -> Tools-Resources > No Such Section",
		});
		expect(review).toMatch(/\[\[Tools-Resources#Talks & Videos\]\] .* — rule section missing\n$/);
	});

	it("a note left in Inbox links its Inbox path", async () => {
		const { review, outcome } = await run([], { reviewNotePath: REVIEW, detectBadPages: true }, THIN);
		expect(outcome.kind).toBe("left");
		expect(review).toMatch(
			new RegExp(`^- \\[ \\] ${DATE} \\[\\[Inbox/05-thin-clip\\]\\] "Just a moment..." <https://example.com/protected-page> — blocked page: just a moment\\n$`)
		);
	});

	it("a clean filing and a duplicate write nothing", async () => {
		const clean = await run([EXTRACT, "MATCH: Tools-Resources", "MATCH: Talks & Videos"], { reviewNotePath: REVIEW });
		expect(clean.outcome.kind).toBe("filed");
		expect(clean.review).toBeNull();

		const dup = await run(["{}"], { reviewNotePath: REVIEW, routingRules: "example.com -> AI-Security" }, SEEN);
		expect(dup.outcome.kind).toBe("duplicate");
		expect(dup.review).toBeNull();
	});

	it("empty path writes nothing", async () => {
		const { app, outcome } = await run([EXTRACT, "Tools-Resources", "NONE"], {});
		expect(outcome.kind).toBe("filed");
		expect(app.listFiles().filter((path) => !(path in FIXTURES) && path !== SEEN)).toEqual([]);
	});

	it("a path inside the KB folder writes nothing", async () => {
		const { app } = await run([EXTRACT, "Tools-Resources", "NONE"], { reviewNotePath: "Knowledge Base/Review.md" });
		expect(app.listFiles()).not.toContain("Knowledge Base/Review.md");
	});
});
