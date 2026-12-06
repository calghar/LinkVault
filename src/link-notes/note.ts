import { App, TFolder, normalizePath } from "obsidian";
import type { LinkVaultSettings } from "../settings";
import { escapeMarkdownUrl } from "../vault";
import { ensureLinksBase } from "./base";
import { validateLinkNotesFolder } from "./paths";
import { appendRelated } from "./related";
import { STATUS_UNREAD } from "./status";

const TITLE_MAX_CHARS = 60;
const MAX_SUFFIX = 99;
const FALLBACK_TITLE = "link";
const FORBIDDEN_CHARS = /[\\/:*?"<>|#^[\]]/g;

export interface LinkNoteFields {
	url: string;
	title: string;
	summary: string;
	// Empty means the Inbox note had no `why`; the property is then left out.
	why: string;
	kind: string;
	field: string;
	// Already filtered to the vault vocabulary; absent means none.
	tags?: string[];
	// Basename of the KB note the row went into.
	kbNote: string;
	// Local date, YYYY-MM-DD.
	dateSaved: string;
}

function cutOnWord(text: string): string {
	if (text.length <= TITLE_MAX_CHARS) return text;
	const head = text.slice(0, TITLE_MAX_CHARS);
	const boundary = text[TITLE_MAX_CHARS] === " " ? TITLE_MAX_CHARS : head.lastIndexOf(" ");
	return (boundary > 0 ? head.slice(0, boundary) : head).trim();
}

// A title with the characters a file name or a wikilink cannot hold removed, cut on a word.
export function safeNoteName(title: string): string {
	const clean = title.replace(FORBIDDEN_CHARS, "").replace(/\s+/g, " ").trim();
	return cutOnWord(clean) || FALLBACK_TITLE;
}

export function linkNoteFileName(date: string, title: string): string {
	return `${date} ${safeNoteName(title)}.md`;
}

// `existing` are the paths already in the folder; null when every suffix up to the cap is taken.
export function freeLinkNotePath(
	folder: string,
	fileName: string,
	existing: string[]
): string | null {
	const taken = new Set(existing.map((p) => p.toLowerCase()));
	const stem = fileName.replace(/\.md$/, "");
	for (let n = 1; n <= MAX_SUFFIX; n++) {
		const path = `${folder}/${n === 1 ? stem : `${stem} ${n}`}.md`;
		if (!taken.has(path.toLowerCase())) return path;
	}
	return null;
}

// Scalars are JSON-quoted, which is valid YAML and survives `:`, `#`, quotes and wikilinks.
export function buildLinkNoteContent(f: LinkNoteFields): string {
	const q = JSON.stringify;
	return [
		"---",
		`url: ${q(f.url)}`,
		`title: ${q(f.title)}`,
		`summary: ${q(f.summary)}`,
		...(f.why.length > 0 ? [`why: ${q(f.why)}`] : []),
		`kind: ${q(f.kind)}`,
		`field: ${q(f.field)}`,
		`tags: ${q(f.tags ?? [])}`,
		`status: ${STATUS_UNREAD}`,
		`date_saved: ${f.dateSaved}`,
		`kb_note: ${q(`[[${f.kbNote}]]`)}`,
		"---",
		"",
		f.summary,
		"",
		...(f.url.length > 0 ? [`[Source](${escapeMarkdownUrl(f.url)})`] : []),
		"",
	].join("\n");
}

export function localDate(now: Date): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// Throws on any failure; the caller keeps the row and reports it. Returns the created path.
export async function createLinkNote(
	app: App,
	settings: LinkVaultSettings,
	fields: Omit<LinkNoteFields, "dateSaved">,
	now = new Date()
): Promise<string> {
	const conflict = validateLinkNotesFolder(settings);
	if (conflict) throw new Error(conflict);

	const folder = normalizePath(settings.linkNotesFolder);
	const node = app.vault.getAbstractFileByPath(folder);
	if (!node) await app.vault.createFolder(folder);

	const dateSaved = localDate(now);
	const existing = node instanceof TFolder ? node.children.map((c) => c.path) : [];
	const path = freeLinkNotePath(folder, linkNoteFileName(dateSaved, fields.title), existing);
	if (path === null) throw new Error(`no free link note name after ${MAX_SUFFIX} tries`);

	const content = buildLinkNoteContent({ ...fields, dateSaved });
	await app.vault.create(
		path,
		settings.relatedLinks
			? appendRelated(app, settings, content, { tags: fields.tags ?? [], kbNote: fields.kbNote })
			: content
	);
	await ensureLinksBase(app, folder);
	return path;
}
