import { normalizePath } from "obsidian";
import type { LinkVaultSettings } from "../settings";

type FolderSettings = Pick<
	LinkVaultSettings,
	"kbFolder" | "inboxFolder" | "linkNotesFolder"
>;

// The real normalizePath maps "" and "/" to "/", so edge slashes are stripped again.
const fold = (path: string): string =>
	normalizePath(path.trim()).replace(/^\/+|\/+$/g, "").toLowerCase();

// Strictly inside: the folder itself and sibling prefixes ("Linksx" vs "Links") do not count.
export function isInsideFolder(path: string, folder: string): boolean {
	const root = fold(folder);
	return root.length > 0 && fold(path).startsWith(`${root}/`);
}

// Returns a message naming the conflict, or null when the folder is usable.
export function validateLinkNotesFolder(settings: FolderSettings): string | null {
	const folder = fold(settings.linkNotesFolder);
	if (folder.length === 0) return "Link notes folder must not be empty.";
	const reserved = [
		["KB folder", settings.kbFolder],
		["inbox folder", settings.inboxFolder],
	];
	for (const [label, other] of reserved) {
		if (folder === fold(other) || isInsideFolder(folder, other)) {
			return `Link notes folder must not be the ${label} or inside it.`;
		}
		// A parent of a reserved folder would make the path filter hide every KB note.
		if (isInsideFolder(other, folder)) {
			return `Link notes folder must not contain the ${label}.`;
		}
	}
	return null;
}
