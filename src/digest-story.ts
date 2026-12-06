// Pure helpers for the generated news digest: story parsing, ordering and the Inbox note.
import { safeNoteName } from "./link-notes/note";
import { escapeMarkdownUrl } from "./vault";

export const OVERVIEW_BASENAME = "000 Overview";
export const SUMMARY_UNAVAILABLE = "*Summary unavailable.*";

const HEADING = "## ";
const BULLET = "> - ";
const SOURCE_SEPARATOR = " · ";
const FALLBACK_STEM = "story";

// A link at the very start of the source line; a plain feed name has no URL.
const SOURCE_LINK = /^\[((?:\\.|[^\\\]])*)\]\(([^)\s]+)\)/;
const BLOCK_ID = /(?:^|\s)\^(story-[0-9a-f]{6}(?:-\d+)?)\s*$/;
const STORY_SUBPATH = /^#\^(story-[0-9a-f]{6}(?:-\d+)?)$/;
// A leading list marker, then any of the characters the generator escapes anywhere.
const ESCAPED = /^(\d*)\\([-+.)])|\\([\\`*_<>$[\]^|])/g;
const ESCAPABLE = /[\\`*_<>$[\]^|]/g;
const LEADING_MARKER = /^(\d*)([-+.)])/;

export interface DigestStory {
	title: string;
	feed: string;
	// Empty unless the source line links an http(s) URL.
	url: string;
	published: string;
	// Empty when the summary is unavailable.
	tldr: string;
	bullets: string[];
	// Empty when the story carries no block id.
	blockId: string;
	// First line of the story (its heading) and the line after its last, 0-based.
	from: number;
	to: number;
}

export function unescapeDigestText(text: string): string {
	return text.replace(
		ESCAPED,
		(_match: string, num?: string, mark?: string, char?: string) =>
			mark !== undefined ? `${num ?? ""}${mark}` : (char ?? "")
	);
}

// Inverse of unescapeDigestText, so text written into a note body renders as plain text.
export function escapeDigestText(text: string): string {
	return text
		.replace(ESCAPABLE, (char) => `\\${char}`)
		.replace(LEADING_MARKER, (_match: string, num: string, mark: string) => `${num}\\${mark}`);
}

export function httpUrl(raw: string): string {
	try {
		const { protocol } = new URL(raw);
		return protocol === "http:" || protocol === "https:" ? raw : "";
	} catch {
		return "";
	}
}

// "#^story-38d683" -> "story-38d683"; null for any other subpath.
export function storyBlockId(subpath: string): string | null {
	return STORY_SUBPATH.exec(subpath)?.[1] ?? null;
}

function parseSource(line: string): { feed: string; url: string; published: string } {
	const link = SOURCE_LINK.exec(line);
	const feed = link ? link[1] : line.split(SOURCE_SEPARATOR)[0];
	const rest = link ? line.slice(link[0].length) : line.slice(feed.length);
	// Anything after a second separator ("also: ...") names other outlets.
	const published = rest.split(SOURCE_SEPARATOR)[1] ?? "";
	return {
		feed: unescapeDigestText(feed.trim()),
		url: link ? httpUrl(link[2]) : "",
		published: unescapeDigestText(published.trim()),
	};
}

function parseStory(lines: string[], from: number, to: number): DigestStory {
	const body = lines.slice(from + 1, to);
	const source = body.find((line) => line.trim() !== "") ?? "";
	const idAt = body.findIndex((line) => BLOCK_ID.test(line));
	let tldr = "";
	let blockId = "";
	if (idAt !== -1) {
		let start = idAt;
		while (start > 0 && body[start - 1].trim() !== "") start--;
		const paragraph = body.slice(start, idAt + 1).map((line) => line.trim()).join(" ");
		const id = BLOCK_ID.exec(paragraph);
		blockId = id?.[1] ?? "";
		const text = paragraph.slice(0, id?.index ?? paragraph.length).trim();
		tldr = text === SUMMARY_UNAVAILABLE ? "" : unescapeDigestText(text);
	}
	return {
		title: unescapeDigestText(lines[from].slice(HEADING.length).trim()),
		...parseSource(source.trim()),
		tldr,
		bullets: body
			.filter((line) => line.startsWith(BULLET))
			.map((line) => unescapeDigestText(line.slice(BULLET.length).trim())),
		blockId,
		from,
		to,
	};
}

// Every `## ` heading starts a story that runs to the next one or the end of the note.
export function parseDigestStories(content: string): DigestStory[] {
	const lines = content.split(/\r?\n/);
	const starts = lines.flatMap((line, i) => (line.startsWith(HEADING) ? [i] : []));
	return starts.map((from, k) => parseStory(lines, from, starts[k + 1] ?? lines.length));
}

// Moves the first item at the cursor to the front; the rest keep their order.
export function cursorFirst<T>(items: T[], atCursor: (item: T) => boolean): T[] {
	const at = items.findIndex(atCursor);
	return at <= 0 ? items : [items[at], ...items.slice(0, at), ...items.slice(at + 1)];
}

// Repeated, so a split "<<%%" cannot reassemble into a Templater delimiter.
export function stripTemplater(text: string): string {
	let current = text;
	for (;;) {
		const next = current.replaceAll("<%", "").replaceAll("%>", "");
		if (next === current) return current;
		current = next;
	}
}

export function storyNoteFileName(title: string): string {
	const stem = safeNoteName(title).replace(/^\.+/, "").trim();
	return `${stem || FALLBACK_STEM}.md`;
}

// Web Clipper property names, JSON-quoted as link notes are, so capture reads it like a clip.
export function buildStoryNote(story: DigestStory): string {
	const q = JSON.stringify;
	const url = stripTemplater(story.url);
	const tldr = stripTemplater(story.tldr);
	const bullets = story.bullets.map(stripTemplater).filter((b) => b.length > 0);
	return [
		"---",
		`url: ${q(url)}`,
		`title: ${q(stripTemplater(story.title))}`,
		...(tldr.length > 0 ? [`description: ${q(tldr)}`] : []),
		`site: ${q(stripTemplater(story.feed))}`,
		`published: ${q(stripTemplater(story.published))}`,
		"---",
		"",
		...(tldr.length > 0 ? [escapeDigestText(tldr), ""] : []),
		...(bullets.length > 0 ? [...bullets.map((b) => `- ${escapeDigestText(b)}`), ""] : []),
		`[Source](${escapeMarkdownUrl(url)})`,
		"",
	].join("\n");
}
