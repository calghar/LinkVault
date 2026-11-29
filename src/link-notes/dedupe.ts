import type { App } from "obsidian";
import type { LinkVaultSettings } from "../settings";
import { normalizeUrl } from "../vault";
import { isInsideFolder } from "./paths";

// Wikilink target without alias or heading: `[[Note|alias]]` and `[[Note#h]]` give `Note`.
const WIKILINK_TARGET = /^\[\[([^\]|#]+)/;

// Name of the KB note holding `url` according to a link note, or null. Always null while link
// notes are off. Falls back to the link note's own name when `kb_note` is missing.
export function findLinkNoteByUrl(
	app: App,
	settings: LinkVaultSettings,
	url: string
): string | null {
	const needle = normalizeUrl(url);
	if (!settings.createLinkNotes || needle.length === 0) return null;

	for (const file of app.vault.getMarkdownFiles()) {
		if (!isInsideFolder(file.path, settings.linkNotesFolder)) continue;
		const fm = app.metadataCache.getFileCache(file)?.frontmatter;
		if (typeof fm?.url !== "string" || normalizeUrl(fm.url) !== needle) continue;
		const target = typeof fm.kb_note === "string" ? WIKILINK_TARGET.exec(fm.kb_note) : null;
		return target?.[1].trim() || file.basename;
	}
	return null;
}
