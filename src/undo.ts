import { Notice, TFile, type App } from "obsidian";
import type { LinkVaultSettings } from "./settings";
import { rebuildKBIndex, trashFile } from "./vault";

const LOG_PREFIX = "[LinkVault]";

// One filed link. Kept in memory only; `contentAfter` is the new note's text right after filing.
export interface FilingRecord {
	targetPath: string;
	section: string;
	row: string;
	createdNote: boolean;
	contentAfter?: string;
	inboxPath: string;
	inboxTrashed: boolean;
	linkNotePath?: string;
	linkNoteMtime?: number;
}

export type UndoAction =
	| { kind: "remove-row"; next: string }
	| { kind: "trash-note" }
	| { kind: "untouched"; reason: string };

export interface UndoReport {
	rowsRemoved: number;
	notesTrashed: number;
	untouched: { path: string; reason: string }[];
	inboxTrashed: number;
	linkNotesTrashed: number;
}

// Removes one line identical to `row` inside `section`; null when there is none.
export function removeRow(content: string, section: string, row: string): string | null {
	const lines = content.split("\n");
	// Same bounds as insertTableRow: from the heading (or the top) to the next H2.
	const from = lines.findIndex((line) => line.trim() === `## ${section}`) + 1;
	const next = lines.slice(from).findIndex((line) => line.startsWith("## "));
	const to = next > -1 ? from + next : lines.length;
	const at = lines.findIndex((line, i) => i >= from && i < to && line === row);
	if (at === -1) return null;
	lines.splice(at, 1);
	return lines.join("\n");
}

// A created note still holding exactly what the run left is trashed; anything edited loses only its row.
export function planUndo(record: FilingRecord, current: string): UndoAction {
	if (record.createdNote && current === record.contentAfter) return { kind: "trash-note" };
	const next = removeRow(current, record.section, record.row);
	return next === null
		? { kind: "untouched", reason: "row was edited or removed" }
		: { kind: "remove-row", next };
}

export function undoSummary(report: UndoReport): string {
	const parts = [
		`LinkVault: undone — ${report.rowsRemoved} rows removed, ${report.notesTrashed} new notes moved to trash.`,
	];
	if (report.untouched.length > 0) {
		const list = report.untouched.map((u) => `${u.path} (${u.reason})`).join(", ");
		parts.push(`Left unchanged: ${list}.`);
	}
	if (report.inboxTrashed > 0) {
		parts.push(`Inbox notes the run trashed, not restored: ${report.inboxTrashed}.`);
	}
	if (report.linkNotesTrashed > 0) {
		parts.push(`Link notes moved to trash: ${report.linkNotesTrashed}.`);
	}
	return parts.join(" ");
}

// Trashes the run's link note only while its mtime still matches creation.
async function undoLinkNote(app: App, record: FilingRecord, report: UndoReport): Promise<void> {
	if (record.linkNotePath === undefined) return;
	const note = app.vault.getAbstractFileByPath(record.linkNotePath);
	if (!(note instanceof TFile)) {
		report.untouched.push({ path: record.linkNotePath, reason: "link note no longer exists" });
	} else if (note.stat.mtime === record.linkNoteMtime) {
		await trashFile(app, note);
		report.linkNotesTrashed++;
	} else {
		report.untouched.push({ path: record.linkNotePath, reason: "link note was edited" });
	}
}

// Reverts `records` newest first. Only exact, unedited traces are removed.
export async function undoRun(
	app: App,
	settings: LinkVaultSettings,
	records: FilingRecord[]
): Promise<UndoReport | null> {
	if (records.length === 0) {
		new Notice("LinkVault: nothing to undo.");
		return null;
	}
	const report: UndoReport = {
		rowsRemoved: 0,
		notesTrashed: 0,
		untouched: [],
		inboxTrashed: records.filter((r) => r.inboxTrashed).length,
		linkNotesTrashed: 0,
	};
	for (const record of [...records].reverse()) {
		await undoLinkNote(app, record, report);
		const file = app.vault.getAbstractFileByPath(record.targetPath);
		if (!(file instanceof TFile)) {
			report.untouched.push({ path: record.targetPath, reason: "note no longer exists" });
			continue;
		}
		const action = planUndo(record, await app.vault.read(file));
		if (action.kind === "trash-note") {
			await trashFile(app, file);
			report.notesTrashed++;
		} else if (action.kind === "remove-row") {
			// Recomputed on the text current at write time, so edits made since the read survive.
			await app.vault.process(file, (data) => removeRow(data, record.section, record.row) ?? data);
			report.rowsRemoved++;
		} else {
			report.untouched.push({ path: record.targetPath, reason: action.reason });
		}
	}
	if (report.notesTrashed > 0) {
		try {
			await rebuildKBIndex(app, settings);
		} catch (err) {
			console.error(LOG_PREFIX, "Index refresh failed:", err);
			new Notice("LinkVault: undone, but index refresh failed.");
		}
	}
	new Notice(undoSummary(report));
	return report;
}
