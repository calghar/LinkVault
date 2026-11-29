import { Notice, type App, type TFile } from "obsidian";
import type { LinkVaultSettings } from "../settings";
import { isInsideFolder } from "./paths";

export const STATUS_UNREAD = "unread";
const STATUS_READ = "read";

// A link note is a markdown file inside the link notes folder (R19: moved-out notes are ignored).
const isLinkNote = (settings: LinkVaultSettings, file: TFile): boolean =>
	file.extension === "md" && isInsideFolder(file.path, settings.linkNotesFolder);

// `rng` returns [0, 1), so the index never reaches the length.
export function pickRandomUnread<T>(
	files: T[],
	getFm: (file: T) => Record<string, unknown> | undefined,
	rng: () => number
): T | null {
	const unread = files.filter((f) => getFm(f)?.status === STATUS_UNREAD);
	return unread.length > 0 ? unread[Math.floor(rng() * unread.length)] : null;
}

export function markRead(app: App, file: TFile): Promise<void> {
	return app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
		fm.status = STATUS_READ;
	});
}

export async function openRandomUnread(app: App, settings: LinkVaultSettings): Promise<void> {
	const file = pickRandomUnread(
		app.vault.getMarkdownFiles().filter((f) => isLinkNote(settings, f)),
		(f) => app.metadataCache.getFileCache(f)?.frontmatter,
		Math.random
	);
	if (!file) {
		new Notice("LinkVault: no unread link notes.");
		return;
	}
	await app.workspace.getLeaf(false).openFile(file);
}

export async function markActiveRead(app: App, settings: LinkVaultSettings): Promise<void> {
	const file = app.workspace.getActiveFile();
	if (!file || !isLinkNote(settings, file)) {
		new Notice("LinkVault: the active file is not a link note.");
		return;
	}
	await markRead(app, file);
}
