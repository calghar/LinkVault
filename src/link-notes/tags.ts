import type { App, CachedMetadata, TFile } from "obsidian";
import type { LinkNoteTagMode } from "../settings";

const LOG_PREFIX = "[LinkVault]";
export const MAX_PICKED_TAGS = 3;
export const PROMPT_VOCABULARY_SIZE = 50;

export function normaliseTag(raw: string): string {
	return raw.trim().replace(/^#+/, "").toLowerCase();
}

// Frontmatter `tags`/`tag` and inline tags, without `#`, in first-seen order.
export function inheritTags(cache: CachedMetadata | null): string[] {
	const fm = cache?.frontmatter;
	const declared = [fm?.tags, fm?.tag].flatMap((v: unknown) => {
		if (Array.isArray(v)) return v.map(String);
		return typeof v === "string" ? v.split(/[,\s]+/) : [];
	});
	const inline = (cache?.tags ?? []).map((t) => t.tag);
	return [...new Set([...declared, ...inline].map(normaliseTag).filter((t) => t.length > 0))];
}

// Every tag in use, most-used first (one count per note), ties alphabetical.
export function buildTagVocabulary(caches: (CachedMetadata | null)[]): string[] {
	const counts = new Map<string, number>();
	for (const cache of caches) {
		for (const tag of inheritTags(cache)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
	}
	return [...counts]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.map(([tag]) => tag);
}

export function filterToVocabulary(tags: string[], vocabulary: string[]): string[] {
	const allowed = new Set(vocabulary.map(normaliseTag));
	return [...new Set(tags.map(normaliseTag))].filter((t) => allowed.has(t));
}

function parsePicks(reply: string): string[] {
	const array = /\[[\s\S]*?\]/.exec(reply);
	if (array) {
		try {
			const parsed: unknown = JSON.parse(array[0]);
			if (Array.isArray(parsed)) return parsed.map(String);
		} catch {
			// Not JSON, such as `[a, b]`: read it as a comma list.
		}
	}
	return reply.replaceAll(/[[\]"']/g, "").split(/[,\n]/);
}

// Accepts a JSON array or a comma list; off-list picks go first, then the cap applies.
export function pickTags(reply: string, vocabulary: string[], max = MAX_PICKED_TAGS): string[] {
	return filterToVocabulary(parsePicks(reply), vocabulary).slice(0, max);
}

function vaultVocabulary(app: App): string[] {
	return buildTagVocabulary(
		app.vault.getMarkdownFiles().map((f) => app.metadataCache.getFileCache(f))
	);
}

// `askTags` gets the tag list and returns the model reply; it is called only in `llm` mode.
// Never throws: tags are optional, so a failure leaves the link note untagged.
export async function resolveLinkNoteTags(
	app: App,
	mode: LinkNoteTagMode,
	target: TFile,
	askTags: (tagList: string) => Promise<string>
): Promise<string[]> {
	if (mode !== "inherit" && mode !== "llm") return [];
	try {
		const vocabulary = vaultVocabulary(app);
		if (mode === "inherit") {
			return filterToVocabulary(inheritTags(app.metadataCache.getFileCache(target)), vocabulary);
		}
		const offered = vocabulary.slice(0, PROMPT_VOCABULARY_SIZE);
		if (offered.length === 0) return [];
		return pickTags(await askTags(offered.join(", ")), offered);
	} catch (err) {
		console.error(LOG_PREFIX, "Link note tags failed:", err);
		return [];
	}
}
