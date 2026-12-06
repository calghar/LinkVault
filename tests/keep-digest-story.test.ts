import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, URL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type LinkVaultPluginType from "../src/main";
import type { StoryPickerModal } from "../src/digest-keep";
import type { DigestStory } from "../src/digest-story";
import type { LinkVaultSettings } from "../src/settings";
import { runBatch, type BatchDeps } from "../src/batch";
import { createFakeApp, loadFixtureVault } from "./fake-app";
// By path: the real `obsidian` types have no Notice log or modal list.
import { noticeLog, openedModals, resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";

// Explicit .ts: a stale gitignored src/main.js would otherwise shadow main.ts under vitest.
const MAIN_MODULE = "../src/main.ts";
const { default: PluginClass } = (await import(
	/* @vite-ignore */ MAIN_MODULE
)) as { default: typeof LinkVaultPluginType };

const FIXTURES = loadFixtureVault();
const DIGEST = loadFixtureVault(fileURLToPath(new URL("./fixtures/digest", import.meta.url)));
const DAY = "Digest/2026-12-06";
const SECURITY = `${DAY}/Security.md`;
const OVERVIEW = `${DAY}/000 Overview.md`;
const AI_SECURITY = "Knowledge Base/AI-Security.md";
const SECTION = "AI Red-Teaming & Evaluation";
const SMALL_MODELS_URL = "https://ml.example.net/small-models-route";

interface StubCommand {
	id: string;
	callback?: () => unknown;
}

type App = ReturnType<typeof createFakeApp>;

async function setup(extra: Record<string, string> = {}, settings: Partial<LinkVaultSettings> = {}) {
	const app = createFakeApp({ ...FIXTURES, ...DIGEST, ...extra });
	const plugin = new PluginClass(app, {} as never);
	await plugin.onload();
	plugin.settings = { ...plugin.settings, provider: "ollama", ...settings };
	const commands = (plugin as unknown as { commands: StubCommand[] }).commands;
	const run = async (id: string): Promise<void> => {
		await commands.find((c) => c.id === id)?.callback?.();
	};
	return { app, plugin, run };
}

const picker = (): StoryPickerModal => openedModals.at(-1) as StoryPickerModal;
const titles = (): string[] => picker().getItems().map((s) => s.title);

// Picks the story titled `title` and waits for the floating filing run to finish.
async function pick(title: string): Promise<DigestStory> {
	const story = picker().getItems().find((s) => s.title === title);
	if (!story) throw new Error(`no story titled ${title}`);
	picker().onChooseItem(story);
	await sleep(20);
	return story;
}

const inboxFiles = (app: App): string[] => app.listFiles().filter((p) => p.startsWith("Inbox/"));
const fixtureInbox = Object.keys(FIXTURES).filter((p) => p.startsWith("Inbox/")).sort();

beforeEach(() => {
	resetNotices();
	openedModals.length = 0;
	vi.spyOn(globalThis.console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("keep digest story guard", () => {
	it("refuses a note outside the digest folder and names the folder", async () => {
		const { app, run } = await setup({ "Digests/x.md": "## T\n[F](https://a.example.com/)\n" });
		const refused = 'LinkVault: the active file is not a note in the "Digest" folder.';

		app.setActive("Inbox/01-arxiv-paper.md");
		await run("keep-digest-story");
		app.setActive("Digests/x.md");
		await run("keep-digest-story");
		app.setActive(null);
		await run("keep-digest-story");

		expect(noticeLog).toEqual([refused, refused, refused]);
		expect(openedModals).toEqual([]);
	});

	it("follows the digest folder setting", async () => {
		const { app, run } = await setup({ "News/a.md": DIGEST[SECURITY] }, { digestFolder: "News" });

		app.setActive("News/a.md");
		await run("keep-digest-story");

		expect(noticeLog).toEqual([]);
		expect(openedModals).toHaveLength(1);
	});

	it("refuses during a batch, before and after the picker", async () => {
		const { app, plugin, run } = await setup();
		app.setActive(SECURITY);
		await run("keep-digest-story");
		expect(openedModals).toHaveLength(1);

		let release!: () => void;
		const gate = new Promise<void>((resolve) => (release = resolve));
		const deps: BatchDeps = {
			processNote: async () => (await gate, { kind: "needs-confirm" }),
			progress: { update: () => undefined, close: () => undefined },
		};
		const batch = runBatch(app, plugin.settings, deps);

		await run("keep-digest-story");
		await pick("Rollup of the week");

		expect(noticeLog).toEqual([
			"LinkVault: a batch run is in progress — run the batch command again to stop it.",
			"LinkVault: a batch run is in progress — run the batch command again to stop it.",
		]);
		expect(openedModals).toHaveLength(1);
		expect(inboxFiles(app)).toEqual(fixtureInbox);
		release();
		await batch;
	});
});

describe("keep digest story picker", () => {
	it("lists a section note's stories with a URL, in note order, with title and feed", async () => {
		const { app, run } = await setup();
		app.setActive(SECURITY);

		await run("keep-digest-story");

		expect(titles()).toEqual([
			"Price of $5 [beta] exploit kits drops",
			"Survey of prompt injection",
			"Rollup of the week",
		]);
		expect(picker().getItemText(picker().getItems()[0])).toBe("Price of $5 [beta] exploit kits drops — Example Feed");
	});

	it("lists the story at the cursor first in edit mode only", async () => {
		const { app, run } = await setup();
		const tldr = DIGEST[SECURITY].split("\n").findIndex((l) => l.endsWith("^story-a1b2c3-2"));
		const expected = ["Rollup of the week", "Price of $5 [beta] exploit kits drops", "Survey of prompt injection"];

		app.setActive(SECURITY);
		app.setCursor(tldr, 3);
		await run("keep-digest-story");
		expect(titles()).toEqual(expected);

		app.setCursor(tldr, 3, "preview");
		await run("keep-digest-story");
		expect(titles()[0]).toBe("Price of $5 [beta] exploit kits drops");
	});

	it("resolves an overview's story links in link order, once each, skipping unresolvable ones", async () => {
		const { app, run } = await setup();
		app.setActive(OVERVIEW);

		await run("keep-digest-story");

		expect(titles()).toEqual([
			"Survey of prompt injection",
			"Small models route links",
			"Price of $5 [beta] exploit kits drops",
		]);
	});

	it("lists the overview story link under the cursor first", async () => {
		const { app, run } = await setup();
		const lines = DIGEST[OVERVIEW].split("\n");
		const cve = lines.findIndex((l) => l.startsWith("- [CVE-2026-0001]"));
		const secondLink = lines[cve].indexOf("[[", lines[cve].indexOf("[[") + 2);

		app.setActive(OVERVIEW);
		app.setCursor(cve, secondLink + 5);
		await run("keep-digest-story");
		expect(titles()).toEqual([
			"Price of $5 [beta] exploit kits drops",
			"Survey of prompt injection",
			"Small models route links",
		]);

		app.setCursor(cve, 0);
		await run("keep-digest-story");
		expect(titles()[0]).toBe("Survey of prompt injection");
	});

	it("shows a notice and no picker when no story has a URL", async () => {
		const plain = "## Only plain\nPlain Feed · Dec 06\n\nNo link here at all. ^story-aaaaaa\n";
		const { app, run } = await setup({ [`${DAY}/Plain.md`]: plain });
		app.setActive(`${DAY}/Plain.md`);

		await run("keep-digest-story");

		expect(noticeLog).toEqual(["LinkVault: no story with a link in Plain."]);
		expect(openedModals).toEqual([]);
	});
});

describe("keep digest story filing", () => {
	it("files the picked story and records it for undo", async () => {
		const { app, run } = await setup();
		app.setActive(`${DAY}/AI & ML.md`);
		await run("keep-digest-story");
		scriptLLM([
			JSON.stringify({ title: "Small models route links", keypoints: "kp", kind: "blog post", domain: "ml" }),
			"MATCH: AI-Security",
			`MATCH: ${SECTION}`,
		]);

		await pick("Small models route links");

		expect(app.readFile(AI_SECURITY)).toContain(`| Small models route links | [Link](${SMALL_MODELS_URL}) | kp |`);
		expect(noticeLog).toEqual([`"Small models route links" -> AI-Security > ${SECTION}`]);
		expect(app.trashed).toEqual(["Inbox/Small models route links.md"]);

		await run("undo-last-filing");

		expect(app.readFile(AI_SECURITY)).toBe(FIXTURES[AI_SECURITY]);
		expect(noticeLog.at(-1)).toContain("1 rows removed");
	});

	it("uses the TL;DR as the clipper description, skipping the extract call", async () => {
		const { app, run } = await setup({}, { useClipperProperties: true });
		app.setActive(`${DAY}/AI & ML.md`);
		await run("keep-digest-story");
		const llm = scriptLLM(["MATCH: AI-Security", `MATCH: ${SECTION}`]);

		await pick("Small models route links");

		expect(llm.requests).toHaveLength(2);
		expect(app.readFile(AI_SECURITY)).toContain(
			`| Small models route links | [Link](${SMALL_MODELS_URL}) | A three-billion-parameter model picks the right note for most saved links in ... |`
		);
	});

	it("a duplicate trashes the note it created and says where the link is filed", async () => {
		const { app, run } = await setup();
		app.setActive(SECURITY);
		await run("keep-digest-story");
		scriptLLM(["{}", "MATCH: AI-Security"]);

		await pick("Survey of prompt injection");

		expect(noticeLog).toEqual(["LinkVault: already filed in AI-Security — nothing written."]);
		expect(app.trashed).toEqual(["Inbox/Survey of prompt injection.md"]);
		expect(inboxFiles(app)).toEqual(fixtureInbox);
		expect(app.readFile(AI_SECURITY)).toBe(FIXTURES[AI_SECURITY]);
	});

	it("any other outcome keeps the note in the Inbox, under a free name", async () => {
		const taken = "Inbox/Small models route links.md";
		const { app, run } = await setup({ [taken]: "---\nurl: https://other.example.com/\n---\n" });
		app.setActive(`${DAY}/AI & ML.md`);
		await run("keep-digest-story");
		scriptLLM([
			JSON.stringify({ title: "Small models", keypoints: "kp", kind: "", domain: "" }),
			"NEW: Topic-Name",
			JSON.stringify({ name: "descriptive-theme-name" }),
		]);

		const story = await pick("Small models route links");

		expect(noticeLog).toEqual(['LinkVault: could not name a note for "Small models" — left in Inbox.']);
		const created = "Inbox/Small models route links 2.md";
		expect(app.readFile(taken)).toBe("---\nurl: https://other.example.com/\n---\n");
		expect(app.readFile(created)).toContain(`url: "${story.url}"`);
		expect(app.trashed).toEqual([]);
	});

	it("waits for the new note to be indexed before filing it", async () => {
		vi.stubGlobal("window", { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout });
		const { app, run } = await setup();
		const created = "Inbox/Small models route links.md";
		app.deferIndex(created);
		app.setActive(`${DAY}/AI & ML.md`);
		await run("keep-digest-story");
		const llm = scriptLLM([
			JSON.stringify({ title: "Small models route links", keypoints: "kp", kind: "", domain: "" }),
			"MATCH: AI-Security",
			`MATCH: ${SECTION}`,
		]);

		await pick("Small models route links");
		expect(app.readFile(created)).toContain(`url: "${SMALL_MODELS_URL}"`);
		expect(llm.requests).toHaveLength(0);

		app.finishIndex(created);
		await sleep(20);

		expect(app.indexListeners()).toBe(0);
		expect(app.readFile(AI_SECURITY)).toContain(`[Link](${SMALL_MODELS_URL})`);
	});
});
