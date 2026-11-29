import { Notice, type App, type TFile } from "obsidian";
import type { LinkVaultSettings } from "./settings";
import type { Outcome } from "./processor";

export const MAX_CONSECUTIVE_ERRORS = 3;
const SUMMARY_NOTICE_MS = 15000;

// "needs-confirm" is emitted by the confirmation work (P2-08); the batch defers it, never asks.
export type BatchOutcome = Outcome | { kind: "needs-confirm" };

export interface BatchSummary {
	total: number;
	filed: number;
	duplicates: number;
	left: { path: string; reason: string }[];
	stoppedBy: "none" | "request" | "errors";
	lastError: string;
}

export interface Progress {
	update(done: number, total: number): void;
	close(): void;
}

export interface BatchDeps {
	processNote(file: TFile): Promise<BatchOutcome>;
	progress: Progress;
}

// Per run: re-invoking the batch sets `stop`; a null `current` means idle.
let current: { stop: boolean } | null = null;

export function isBatchRunning(): boolean {
	return current !== null;
}

// Single-note processing and a batch both write the KB, so they never overlap.
export function refuseDuringBatch(): boolean {
	if (!isBatchRunning()) return false;
	new Notice("LinkVault: a batch run is in progress — run the batch command again to stop it.");
	return true;
}

// One Notice, edited in place (setMessage) rather than a new one per note.
export function noticeProgress(): Progress {
	let notice: Notice | null = null;
	return {
		update(done, total) {
			const message = `LinkVault: ${done}/${total}`;
			if (notice) notice.setMessage(message);
			else notice = new Notice(message, 0);
		},
		close() {
			notice?.hide();
		},
	};
}

function inboxNotes(app: App, settings: LinkVaultSettings): TFile[] {
	const prefix = settings.inboxFolder.toLowerCase() + "/";
	return app.vault
		.getMarkdownFiles()
		.filter((f) => f.path.toLowerCase().startsWith(prefix))
		.sort((a, b) => a.path.localeCompare(b.path));
}

function leftReason(outcome: Exclude<BatchOutcome, { kind: "filed" | "duplicate" }>): string {
	switch (outcome.kind) {
		case "left-unnamed":
			return "could not name a note";
		case "no-kb-files":
			return "no KB notes found";
		case "match-error":
			return outcome.message;
		case "left":
			return outcome.reason;
		case "needs-confirm":
			return "needs confirmation";
	}
}

async function processOne(
	deps: BatchDeps,
	file: TFile
): Promise<BatchOutcome> {
	try {
		return await deps.processNote(file);
	} catch (err) {
		return {
			kind: "match-error",
			message: err instanceof Error ? err.message : String(err),
		};
	}
}

// Returns null when a run is already active: the call asks that run to stop after its current note.
export async function runBatch(
	app: App,
	settings: LinkVaultSettings,
	deps: BatchDeps
): Promise<BatchSummary | null> {
	if (current) {
		current.stop = true;
		return null;
	}
	const run = { stop: false };
	current = run;
	try {
		const files = inboxNotes(app, settings);
		const summary: BatchSummary = {
			total: files.length,
			filed: 0,
			duplicates: 0,
			left: [],
			stoppedBy: "none",
			lastError: "",
		};
		let errorStreak = 0;
		deps.progress.update(0, files.length);
		for (const [index, file] of files.entries()) {
			if (run.stop) {
				summary.stoppedBy = "request";
				break;
			}
			const outcome = await processOne(deps, file);
			errorStreak = outcome.kind === "match-error" ? errorStreak + 1 : 0;
			if (outcome.kind === "filed") summary.filed++;
			else if (outcome.kind === "duplicate") summary.duplicates++;
			else summary.left.push({ path: file.path, reason: leftReason(outcome) });
			if (outcome.kind === "match-error") summary.lastError = outcome.message;
			deps.progress.update(index + 1, files.length);
			if (errorStreak >= MAX_CONSECUTIVE_ERRORS) {
				summary.stoppedBy = "errors";
				break;
			}
		}
		return summary;
	} finally {
		current = null;
		deps.progress.close();
	}
}

export function summaryHeadline(summary: BatchSummary): string {
	const counts = `LinkVault: ${summary.filed} filed, ${summary.duplicates} duplicate, ${summary.left.length} left in Inbox`;
	if (summary.stoppedBy === "request") return `${counts} (stopped).`;
	if (summary.stoppedBy === "errors") {
		return `${counts} (stopped after ${MAX_CONSECUTIVE_ERRORS} errors in a row: ${summary.lastError}).`;
	}
	return `${counts}.`;
}

// Each note left in Inbox is listed with its reason and a link that opens it.
export function showSummary(app: App, summary: BatchSummary): void {
	if (summary.total === 0) {
		new Notice("LinkVault: no notes to process.");
		return;
	}
	const message = createFragment((root) => {
		root.createEl("div", { text: summaryHeadline(summary) });
		for (const { path, reason } of summary.left) {
			const line = root.createEl("div");
			const link = line.createEl("a", { text: path });
			link.addEventListener("click", () => void app.workspace.openLinkText(path, ""));
			line.append(` — ${reason}`);
		}
	});
	new Notice(message, SUMMARY_NOTICE_MS);
}
