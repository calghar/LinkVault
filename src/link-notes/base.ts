import type { App } from "obsidian";
import { STATUS_UNREAD } from "./status";

export const BASE_FILE_NAME = "LinkVault.base";
const LOG_PREFIX = "[LinkVault]";
const UNREAD_AGE = "7d";
const COLUMNS = ["file.name", "note.kind", "note.status", "note.date_saved", "note.kb_note"];

// JSON strings are valid YAML double-quoted scalars; the same quoting builds expression literals.
const q = JSON.stringify;

const view = (name: string, extra: string[] = []): string[] => [
	"  - type: table",
	`    name: ${q(name)}`,
	...extra,
	"    order:",
	...COLUMNS.map((c) => `      - ${c}`),
];

// Syntax: https://help.obsidian.md/bases/syntax
export function buildLinksBase(folder: string): string {
	return [
		"filters:",
		"  and:",
		`    - ${q(`file.inFolder(${q(folder)})`)}`,
		`    - ${q('file.ext == "md"')}`,
		"views:",
		...view("All links"),
		...view("Unread over 7 days", [
			"    filters:",
			"      and:",
			`        - ${q(`status == ${q(STATUS_UNREAD)}`)}`,
			`        - ${q(`date_saved < today() - ${q(UNREAD_AGE)}`)}`,
		]),
		...view("By KB note", ["    groupBy:", "      property: note.kb_note", "      direction: ASC"]),
		"",
	].join("\n");
}

// Create-if-absent: an existing file is never written. Failure is logged, never thrown.
export async function ensureLinksBase(app: App, folder: string): Promise<void> {
	const path = `${folder}/${BASE_FILE_NAME}`;
	try {
		if (app.vault.getAbstractFileByPath(path)) return;
		await app.vault.create(path, buildLinksBase(folder));
	} catch (err) {
		console.error(LOG_PREFIX, "Base file failed:", err);
	}
}
