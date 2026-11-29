// Pure capture-stage helpers: Web Clipper properties and bad-page detection.

type Frontmatter = Record<string, unknown> | undefined;

// A shorter description says too little to stand in for the extract call.
export const MIN_DESCRIPTION_CHARS = 20;

// Order of the lines prepended to the extract input.
export const CLIPPER_PROPERTIES = [
	"site",
	"author",
	"published",
	"description",
	"tags",
	"highlights",
] as const;

const LIST_SEPARATOR = ", ";

function textOf(value: unknown): string {
	if (typeof value === "string") return value.trim();
	if (!Array.isArray(value)) return "";
	return value
		.filter((item): item is string => typeof item === "string")
		.map((item) => item.trim())
		.filter((item) => item.length > 0)
		.join(LIST_SEPARATOR);
}

// The clipper's title and description, when the description can stand in for an extract call.
export function usableClipperSummary(
	fm: Frontmatter
): { title: string; description: string } | null {
	const title = typeof fm?.title === "string" ? fm.title.trim() : "";
	const description = typeof fm?.description === "string" ? fm.description.trim() : "";
	if (title.length === 0 || description.length < MIN_DESCRIPTION_CHARS) return null;
	if (description.toLowerCase() === title.toLowerCase()) return null;
	return { title, description };
}

// `name: value` lines for each present clipper property, then a blank line; "" when none.
export function clipperBlock(fm: Frontmatter): string {
	const lines = CLIPPER_PROPERTIES.map((key) => [key, textOf(fm?.[key])] as const)
		.filter(([, value]) => value.length > 0)
		.map(([key, value]) => `${key}: ${value}`);
	return lines.length > 0 ? `${lines.join("\n")}\n\n` : "";
}

// The property block counts toward the limit, so the note body is what gets cut.
export function withClipperBlock(fm: Frontmatter, body: string, maxChars: number): string {
	return (clipperBlock(fm) + body).slice(0, maxChars);
}

// Below the minimum a page has nothing to file; below the ceiling a block phrase marks a wall.
export const BAD_PAGE_MIN_WORDS = 25;
export const BAD_PAGE_PHRASE_MAX_WORDS = 150;

export const BAD_PAGE_PHRASES = [
	"just a moment",
	"enable javascript and cookies",
	"verify you are human",
	"access denied",
	"page not found",
	"sign in to continue",
] as const;

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

// `empty page`, `blocked page: <phrase>`, or null when the note is worth sending to the model.
export function detectBadPage(noteContent: string): string | null {
	const body = noteContent.replace(FRONTMATTER, "");
	const words = body.match(/\S+/g)?.length ?? 0;
	if (words < BAD_PAGE_PHRASE_MAX_WORDS) {
		const text = body.toLowerCase().replaceAll(/\s+/g, " ");
		const phrase = BAD_PAGE_PHRASES.find((p) => text.includes(p));
		if (phrase) return `blocked page: ${phrase}`;
	}
	return words < BAD_PAGE_MIN_WORDS ? "empty page" : null;
}
