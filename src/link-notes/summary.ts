import { truncate } from "../vault";

export const SUMMARY_MAX_CHARS = 500;

// The `summary` of a parsed model reply, capped; the row's key points when it holds no text.
export function parseSummary(
	parsed: Record<string, string> | null,
	fallback: string
): string {
	const text = (parsed?.summary ?? "").replaceAll(/\s+/g, " ").trim();
	return text.length > 0 ? truncate(text, SUMMARY_MAX_CHARS) : fallback;
}

// The Inbox `why` as typed, or "" when it is missing, not a string, or blank.
export function inboxWhy(frontmatter: Record<string, unknown> | undefined): string {
	const why = frontmatter?.why;
	return typeof why === "string" && why.trim().length > 0 ? why : "";
}
