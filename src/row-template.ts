import { App, TFile, TFolder, normalizePath } from "obsidian";
import type { LinkVaultSettings } from "./settings";
import { escapeMarkdownUrl, escapeTableCell, formatTableRow } from "./vault";
import { freeLinkNotePath, linkNoteFileName, localDate } from "./link-notes/note";
import { validateLinkNotesFolder } from "./link-notes/paths";

export interface RowValues {
	title: string;
	url: string;
	keypoints: string;
	date: string;
	kind: string;
	field: string;
	tags: string;
	// Wikilink to the link note; empty when link notes are off.
	note: string;
}

const VARIABLE = /\{\{(\w+)\}\}/g;
const URL_VARIABLE = "({{url}})";
// An escaped pipe is cell text, not a column boundary.
const COLUMN_BOUNDARY = /(?<!\\)\|/;

const cellCount = (row: string): number => row.split(COLUMN_BOUNDARY).length - 2;

// Empty means the built-in row, byte-equal to formatTableRow; unknown variables stay verbatim.
export function renderRow(template: string, values: RowValues): string {
	const row = template.trim();
	if (row === "") return formatTableRow(values.title, values.url, values.keypoints);
	const cells: Record<string, string> = Object.fromEntries(
		(Object.entries(values) as [string, string][]).map(([key, value]) => [key, escapeTableCell(value)])
	);
	cells.url = escapeTableCell(escapeMarkdownUrl(values.url));
	return row.replaceAll(VARIABLE, (match, key: string) =>
		Object.hasOwn(cells, key) ? cells[key] : match
	);
}

// Returns a message naming the problem, or null when the template is usable.
export function validateRowTemplate(template: string, headerMarker: string): string | null {
	const row = template.trim();
	if (row === "") return null;
	if (row.includes("\n")) return "Row template must be a single line.";
	if (!row.startsWith("|") || !row.endsWith("|")) {
		return 'Row template must start and end with "|".';
	}
	if (!row.includes(URL_VARIABLE)) {
		return `Row template must contain ${URL_VARIABLE}, or duplicate detection stops working.`;
	}
	const wanted = cellCount(headerMarker.trim());
	if (cellCount(row) !== wanted) {
		return `Row template has ${cellCount(row)} cells; the table header has ${wanted}.`;
	}
	return null;
}

// A stored template that fails validation (e.g. the header changed since) falls back to the built-in row.
export function activeRowTemplate(settings: LinkVaultSettings): string {
	return validateRowTemplate(settings.rowTemplate, settings.headerMarker) === null
		? settings.rowTemplate
		: "";
}

// The name the link note will get; empty when link notes are off or cannot be written.
function linkNoteWikilink(app: App, settings: LinkVaultSettings, title: string, date: string): string {
	if (!settings.createLinkNotes || validateLinkNotesFolder(settings) !== null) return "";
	const folder = normalizePath(settings.linkNotesFolder);
	const node = app.vault.getAbstractFileByPath(folder);
	const existing = node instanceof TFolder ? node.children.map((c) => c.path) : [];
	const path = freeLinkNotePath(folder, linkNoteFileName(date, title), existing);
	return path === null ? "" : `[[${path.slice(folder.length + 1).replace(/\.md$/, "")}]]`;
}

export function rowValues(
	app: App,
	settings: LinkVaultSettings,
	fields: Pick<RowValues, "title" | "url" | "keypoints" | "kind" | "field">,
	targetFile: TFile,
	now = new Date()
): RowValues {
	const date = localDate(now);
	const tags = app.metadataCache.getFileCache(targetFile)?.tags ?? [];
	return {
		...fields,
		date,
		tags: [...new Set(tags.map((t) => t.tag))].join(" "),
		note: linkNoteWikilink(app, settings, fields.title, date),
	};
}
