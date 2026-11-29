import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TFile } from "obsidian";
import type LinkVaultPluginType from "../src/main";
import { createFakeApp, loadFixtureVault } from "./fake-app";
// By path: the real `obsidian` types have no Notice log.
import { noticeLog, resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import {
	MAX_CONSECUTIVE_ERRORS,
	isBatchRunning,
	runBatch,
	summaryHeadline,
	type BatchDeps,
	type BatchOutcome,
	type Progress,
} from "../src/batch";
import { processInboxNote } from "../src/processor";
import { DEFAULT_SETTINGS } from "../src/settings";

const impl = vi.hoisted(() => ({ processLink: vi.fn(() => Promise.resolve()) }));
vi.mock("../src/processor", async (importOriginal) => ({
	...(await importOriginal<typeof import("../src/processor")>()),
	processLink: () => impl.processLink(),
}));

// Explicit .ts: a stale gitignored src/main.js would otherwise shadow main.ts under vitest.
const MAIN_MODULE = "../src/main.ts";
const { default: PluginClass } = (await import(
	/* @vite-ignore */ MAIN_MODULE
)) as { default: typeof LinkVaultPluginType };

const SETTINGS = { ...DEFAULT_SETTINGS, provider: "ollama" as const };
const FILED: BatchOutcome = { kind: "filed", title: "t", target: "n", section: "s" };
const ERROR: BatchOutcome = { kind: "match-error", message: "provider down" };
const DEFERRED: BatchOutcome = { kind: "needs-confirm" };

const FIXTURES = loadFixtureVault();
const ARXIV = "Inbox/01-arxiv-paper.md";
const SEEN = "Inbox/06-seen-before.md";
const SEEN_NOTE =
	'---\ntitle: "Seen before"\nurl: https://example.com/injection-survey/\n---\n\nBody.\n';
const ARXIV_EXTRACT = JSON.stringify({
	title: "Indirect Prompt Injection Attacks",
	keypoints: "Benchmark of injection attacks on tool-using agents",
	kind: "paper",
	domain: "ai security",
});
const SECTION = "AI Red-Teaming & Evaluation";

function inboxVault(...names: string[]): ReturnType<typeof createFakeApp> {
	const files: Record<string, string> = {};
	for (const name of names) files[`Inbox/${name}`] = `---\nurl: https://x.test/${name}\n---\n`;
	return createFakeApp({ ...files, "Knowledge Base/Index.md": "# Index" });
}

function progressLog(): Progress & { updates: string[]; closed: number[] } {
	const updates: string[] = [];
	const closed: number[] = [];
	return {
		updates,
		closed,
		update: (done, total) => void updates.push(`${done}/${total}`),
		close: () => void closed.push(updates.length),
	};
}

// Replays `outcomes` in call order and records each note path it was given.
function fakeDeps(outcomes: BatchOutcome[]): BatchDeps & { calls: string[]; progress: ReturnType<typeof progressLog> } {
	const calls: string[] = [];
	return {
		calls,
		progress: progressLog(),
		processNote: (file) => {
			calls.push(file.path);
			return Promise.resolve(outcomes[calls.length - 1] ?? FILED);
		},
	};
}

beforeEach(() => {
	resetNotices();
	impl.processLink.mockClear();
});

describe("runBatch", () => {
	it("path-order", async () => {
		const app = inboxVault("b.md", "sub/c.md", "a.md");
		const deps = fakeDeps([]);

		const summary = await runBatch(app, SETTINGS, deps);

		expect(deps.calls).toEqual(["Inbox/a.md", "Inbox/b.md", "Inbox/sub/c.md"]);
		expect(summary).toMatchObject({ total: 3, filed: 3, stoppedBy: "none" });
		expect(deps.progress.updates).toEqual(["0/3", "1/3", "2/3", "3/3"]);
		expect(deps.progress.closed).toEqual([4]);
	});

	it("trash-only-filed", async () => {
		const kb = Object.fromEntries(
			Object.entries(FIXTURES).filter(([path]) => !path.startsWith("Inbox/"))
		);
		const app = createFakeApp({ ...kb, [ARXIV]: FIXTURES[ARXIV], [SEEN]: SEEN_NOTE });
		scriptLLM([ARXIV_EXTRACT, "MATCH: AI-Security", `MATCH: ${SECTION}`, "{}", "MATCH: AI-Security"]);
		const deps: BatchDeps = {
			processNote: (file: TFile) => processInboxNote(app, SETTINGS, file),
			progress: progressLog(),
		};

		const summary = await runBatch(app, SETTINGS, deps);

		expect(app.trashed).toEqual([ARXIV]);
		expect(summary).toMatchObject({ filed: 1, duplicates: 1, left: [] });
	});

	it("needs-confirm-deferred", async () => {
		const app = inboxVault("a.md", "b.md", "c.md");
		const deps = fakeDeps([FILED, DEFERRED, FILED]);

		const summary = await runBatch(app, SETTINGS, deps);

		expect(deps.calls).toHaveLength(3);
		expect(summary).toMatchObject({
			filed: 2,
			left: [{ path: "Inbox/b.md", reason: "needs confirmation" }],
		});
		expect(app.trashed).toEqual([]);
		expect(summaryHeadline(summary!)).toBe(
			"LinkVault: 2 filed, 0 duplicate, 1 left in Inbox."
		);
	});

	it("left-reason-listed", async () => {
		const app = inboxVault("a.md");
		const left: BatchOutcome = { kind: "left", reason: "blocked page: just a moment" };

		const summary = await runBatch(app, SETTINGS, fakeDeps([left]));

		expect(summary).toMatchObject({
			left: [{ path: "Inbox/a.md", reason: "blocked page: just a moment" }],
		});
	});

	it("stop-on-reinvoke", async () => {
		const app = inboxVault("a.md", "b.md", "c.md");
		const deps = fakeDeps([]);
		let reinvoked: unknown = "unset";
		const processNote = deps.processNote.bind(deps);
		deps.processNote = async (file) => {
			if (deps.calls.length === 0) reinvoked = await runBatch(app, SETTINGS, deps);
			return processNote(file);
		};

		const summary = await runBatch(app, SETTINGS, deps);

		expect(reinvoked).toBeNull();
		expect(deps.calls).toEqual(["Inbox/a.md"]);
		expect(summary).toMatchObject({ filed: 1, stoppedBy: "request" });
		expect(isBatchRunning()).toBe(false);
	});

	it("three-provider-errors-stop", async () => {
		const app = inboxVault("a.md", "b.md", "c.md", "d.md", "e.md");
		const deps = fakeDeps([ERROR, ERROR, ERROR, FILED, FILED]);

		const summary = await runBatch(app, SETTINGS, deps);

		expect(MAX_CONSECUTIVE_ERRORS).toBe(3);
		expect(deps.calls).toHaveLength(3);
		expect(summary).toMatchObject({ stoppedBy: "errors", lastError: "provider down" });
		expect(summary!.left.map((l) => l.reason)).toEqual(Array(3).fill("provider down"));
		expect(summaryHeadline(summary!)).toContain("stopped after 3 errors in a row: provider down");
	});

	it("errors-reset-on-success", async () => {
		const app = inboxVault("a.md", "b.md", "c.md", "d.md", "e.md");
		const deps = fakeDeps([ERROR, ERROR, FILED, ERROR, ERROR]);

		const summary = await runBatch(app, SETTINGS, deps);

		expect(deps.calls).toHaveLength(5);
		expect(summary).toMatchObject({ stoppedBy: "none", filed: 1 });
	});

	it("thrown-error-counts-as-error", async () => {
		const app = inboxVault("a.md", "b.md");
		const deps = fakeDeps([]);
		deps.processNote = () => Promise.reject(new Error("boom"));

		const summary = await runBatch(app, SETTINGS, deps);

		expect(summary!.left).toEqual([
			{ path: "Inbox/a.md", reason: "boom" },
			{ path: "Inbox/b.md", reason: "boom" },
		]);
	});
});

describe("single command during a batch", () => {
	it("single-refused-while-running", async () => {
		const app = inboxVault("a.md");
		const plugin = new PluginClass(createFakeApp({}), {} as never);
		await plugin.onload();
		const commands = (plugin as unknown as { commands: { id: string; callback: () => Promise<void> }[] }).commands;
		const single = commands.find((c) => c.id === "process-link-to-kb")!.callback;
		let release!: () => void;
		const gate = new Promise<void>((resolve) => (release = resolve));
		const deps = fakeDeps([]);
		deps.processNote = async () => (await gate, FILED);

		const running = runBatch(app, SETTINGS, deps);
		await single();

		expect(noticeLog).toHaveLength(1);
		expect(noticeLog[0]).toContain("batch run is in progress");
		expect(impl.processLink).not.toHaveBeenCalled();

		release();
		await running;
		await single();

		expect(impl.processLink).toHaveBeenCalledTimes(1);
	});
});
