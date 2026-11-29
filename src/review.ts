import { App, Notice, TFile, normalizePath } from "obsidian";
import type { LinkVaultSettings } from "./settings";
import type { Outcome } from "./processor";
import { logError } from "./log";

export const REASON_BARE_NAME = "bare-name match";
export const REASON_SECTION_FALLBACK = "no clear section";

export interface ReviewEntry {
	date: string;
	// Wikilink target without brackets: "Target#Section" or the Inbox path.
	link: string;
	title: string;
	url: string;
	reason: string;
}

export interface NoteSource {
	url: string;
	title: string;
	inboxPath: string;
}

const oneLine = (text: string): string => text.replaceAll(/\s+/g, " ").trim();

export function formatReviewLine(entry: ReviewEntry): string {
	const url = entry.url ? ` <${oneLine(entry.url)}>` : "";
	return `- [ ] ${entry.date} [[${oneLine(entry.link)}]] "${oneLine(entry.title)}"${url} — ${oneLine(entry.reason)}`;
}

export function reviewDate(now: Date): string {
	const pad = (n: number): string => String(n).padStart(2, "0");
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// A wrong stored type reads as empty, so the feature stays off.
export function reviewNotePathOf(settings: LinkVaultSettings): string {
	return typeof settings.reviewNotePath === "string" ? settings.reviewNotePath.trim() : "";
}

function inside(path: string, folder: string): boolean {
	const dir = normalizePath(folder).toLowerCase();
	return dir !== "" && (path === dir || path.startsWith(`${dir}/`));
}

// The review note must stay out of the folders the plugin scans, or it would be read as a KB note or an inbox link.
export function reviewPathAllowed(path: string, kbFolder: string, inboxFolder: string): boolean {
	const normal = normalizePath(path).toLowerCase();
	return !inside(normal, kbFolder) && !inside(normal, inboxFolder);
}

export function reviewSource(app: App, file: TFile): NoteSource {
	const fm = app.metadataCache.getFileCache(file)?.frontmatter;
	return {
		url: typeof fm?.url === "string" ? fm.url : "",
		title: typeof fm?.title === "string" ? fm.title : file.basename,
		inboxPath: file.path,
	};
}

// Reasons for the notes left in Inbox; a filed item reports the flags the processor collected.
function leftReason(outcome: Outcome): string | null {
	switch (outcome.kind) {
		case "left":
			return outcome.reason;
		case "left-unnamed":
			return "could not name a note";
		case "needs-confirm":
			return "needs confirmation";
		case "no-kb-files":
			return "no KB notes found";
		case "match-error":
			return outcome.message;
		default:
			return null;
	}
}

export function reviewEntryFor(
	outcome: Outcome,
	source: NoteSource,
	flags: string[],
	date: string
): ReviewEntry | null {
	const { url } = source;
	if (outcome.kind === "filed") {
		if (flags.length === 0) return null;
		return {
			date,
			link: `${outcome.target}#${outcome.section}`,
			title: outcome.title,
			url,
			reason: flags.join("; "),
		};
	}
	const reason = leftReason(outcome);
	if (reason === null) return null;
	const title = outcome.kind === "left-unnamed" ? outcome.title : source.title;
	return { date, link: source.inboxPath.replace(/\.md$/, ""), title, url, reason };
}

// Append-only: an existing review note keeps every line it has.
export async function appendReviewLine(app: App, path: string, line: string): Promise<void> {
	const normal = normalizePath(path);
	const existing = app.vault.getAbstractFileByPath(normal);
	if (existing instanceof TFile) {
		await app.vault.process(existing, (data) => `${data}${data === "" || data.endsWith("\n") ? "" : "\n"}${line}\n`);
		return;
	}
	const dir = normal.split("/").slice(0, -1).join("/");
	if (dir !== "" && !app.vault.getAbstractFileByPath(dir)) await app.vault.createFolder(dir);
	await app.vault.create(normal, `${line}\n`);
}

// A failed write must never undo or hide the filing, so it is reported and swallowed.
export async function recordReview(
	app: App,
	settings: LinkVaultSettings,
	outcome: Outcome,
	source: NoteSource,
	flags: string[],
	now: Date = new Date()
): Promise<void> {
	const path = reviewNotePathOf(settings);
	if (path === "" || !reviewPathAllowed(path, settings.kbFolder, settings.inboxFolder)) return;
	const entry = reviewEntryFor(outcome, source, flags, reviewDate(now));
	if (!entry) return;
	try {
		await appendReviewLine(app, path, formatReviewLine(entry));
	} catch (err) {
		logError("Review note write failed:", err);
		new Notice("LinkVault: could not write the review note.");
	}
}
