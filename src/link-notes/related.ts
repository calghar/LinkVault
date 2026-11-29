import type { App } from "obsidian";
import type { LinkVaultSettings } from "../settings";
import { logError } from "../log";
import { writeManagedRegion } from "../vault";
import { isInsideFolder } from "./paths";
import { inheritTags } from "./tags";

export const MAX_RELATED = 5;
export const RELATED_BEGIN = "<!-- BEGIN LinkVault related -->";
export const RELATED_END = "<!-- END LinkVault related -->";
const NO_RELATED = "_No related links yet._";

export interface RelatedTarget {
	tags: string[];
	// KB note basename, without brackets.
	kbNote: string;
}

export interface RelatedCandidate extends RelatedTarget {
	path: string;
	// YYYY-MM-DD, or empty when absent.
	dateSaved: string;
}

// Shared tags plus 1 for the same KB note; tags are already normalised.
const score = (t: RelatedTarget, c: RelatedCandidate): number =>
	c.tags.filter((tag) => t.tags.includes(tag)).length + (c.kbNote !== "" && c.kbNote === t.kbNote ? 1 : 0);

// Score 0 is dropped; order is score, newest `dateSaved`, then path.
export function scoreRelated(t: RelatedTarget, others: RelatedCandidate[], max = MAX_RELATED): RelatedCandidate[] {
	return others
		.map((c) => ({ c, s: score(t, c) }))
		.filter(({ s }) => s > 0)
		.sort((a, b) => b.s - a.s || b.c.dateSaved.localeCompare(a.c.dateSaved) || a.c.path.localeCompare(b.c.path))
		.slice(0, max)
		.map(({ c }) => c);
}

export function renderRelated(related: RelatedCandidate[]): string {
	const name = (path: string) => path.split("/").pop()?.replace(/\.md$/, "");
	return related.length > 0 ? related.map((c) => `- [[${name(c.path)}]]`).join("\n") : NO_RELATED;
}

export function linkNoteCandidates(app: App, settings: LinkVaultSettings): RelatedCandidate[] {
	return app.vault
		.getMarkdownFiles()
		.filter((f) => isInsideFolder(f.path, settings.linkNotesFolder))
		.map((f) => {
			const cache = app.metadataCache.getFileCache(f);
			const { kb_note: kb, date_saved: date } = (cache?.frontmatter ?? {}) as Record<string, unknown>;
			return {
				path: f.path,
				tags: inheritTags(cache),
				kbNote: typeof kb === "string" ? kb.replace(/^\[\[|(\|.*)?\]\]$/g, "").trim() : "",
				dateSaved: typeof date === "string" ? date : "",
			};
		});
}

// Optional extra: on any failure the link note is written without the region.
export function appendRelated(app: App, settings: LinkVaultSettings, content: string, t: RelatedTarget): string {
	try {
		const body = renderRelated(scoreRelated(t, linkNoteCandidates(app, settings)));
		return writeManagedRegion(content, body, RELATED_BEGIN, RELATED_END).text;
	} catch (err) {
		logError("Related links failed:", err);
		return content;
	}
}
