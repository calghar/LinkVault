import {
	FuzzySuggestModal,
	MarkdownView,
	Notice,
	TFolder,
	normalizePath,
	parseLinktext,
	type App,
	type EditorPosition,
	type LinkCache,
	type TFile,
} from "obsidian";
import type { LinkVaultSettings } from "./settings";
import type { Confirmer } from "./confirm-modal";
import type { FilingRecord } from "./undo";
import { processInboxNote, reportOutcome } from "./processor";
import { trashFile } from "./vault";
import { isInsideFolder } from "./link-notes/paths";
import { freeLinkNotePath } from "./link-notes/note";
import {
	OVERVIEW_BASENAME,
	buildStoryNote,
	cursorFirst,
	parseDigestStories,
	storyBlockId,
	storyNoteFileName,
	type DigestStory,
} from "./digest-story";

// Obsidian indexes a new file asynchronously; capture reads its properties from that index.
const INDEX_WAIT_MS = 10_000;

export class StoryPickerModal extends FuzzySuggestModal<DigestStory> {
	private readonly stories: DigestStory[];
	private readonly onPick: (story: DigestStory) => void;

	constructor(app: App, stories: DigestStory[], onPick: (story: DigestStory) => void) {
		super(app);
		this.stories = stories;
		this.onPick = onPick;
		this.setPlaceholder("Pick a story to keep");
	}

	getItems(): DigestStory[] {
		return this.stories;
	}

	getItemText(story: DigestStory): string {
		return `${story.title} — ${story.feed}`;
	}

	onChooseItem(story: DigestStory): void {
		this.onPick(story);
	}
}

// The editor's text and cursor while the file is open in edit mode, else null.
function editing(app: App, file: TFile): { content: string; cursor: EditorPosition } | null {
	const view = app.workspace.getActiveViewOfType(MarkdownView);
	if (view?.file?.path !== file.path || view.getMode() !== "source") return null;
	return { content: view.editor.getValue(), cursor: view.editor.getCursor() };
}

function onLink(link: LinkCache, cursor: EditorPosition): boolean {
	const { start, end } = link.position;
	return start.line === cursor.line && start.col <= cursor.ch && cursor.ch <= end.col;
}

async function overviewStories(
	app: App,
	overview: TFile,
	cursor: EditorPosition | null
): Promise<DigestStory[]> {
	const links = app.metadataCache.getFileCache(overview)?.links ?? [];
	const ordered = cursor ? cursorFirst(links, (link) => onLink(link, cursor)) : links;
	const parsed = new Map<string, DigestStory[]>();
	const seen = new Set<string>();
	const stories: DigestStory[] = [];
	for (const link of ordered) {
		const { path, subpath } = parseLinktext(link.link);
		const id = storyBlockId(subpath);
		const target = id ? app.metadataCache.getFirstLinkpathDest(path, overview.path) : null;
		if (!id || !target || seen.has(`${target.path}#${id}`)) continue;
		seen.add(`${target.path}#${id}`);
		let section = parsed.get(target.path);
		if (!section) {
			section = parseDigestStories(await app.vault.cachedRead(target));
			parsed.set(target.path, section);
		}
		const story = section.find((s) => s.blockId === id);
		if (story) stories.push(story);
	}
	return stories;
}

// The active digest note's stories with a URL, the one at the cursor first; null after a notice.
export async function keepableStories(
	app: App,
	settings: LinkVaultSettings
): Promise<DigestStory[] | null> {
	const file = app.workspace.getActiveFile();
	if (!file || file.extension !== "md" || !isInsideFolder(file.path, settings.digestFolder)) {
		new Notice(`LinkVault: the active file is not a note in the "${settings.digestFolder}" folder.`);
		return null;
	}
	const edit = editing(app, file);
	const cursor = edit?.cursor ?? null;
	let stories: DigestStory[];
	if (file.basename === OVERVIEW_BASENAME) {
		stories = await overviewStories(app, file, cursor);
	} else {
		const all = parseDigestStories(edit?.content ?? (await app.vault.cachedRead(file)));
		stories = cursor ? cursorFirst(all, (s) => cursor.line >= s.from && cursor.line < s.to) : all;
	}
	const keepable = stories.filter((s) => s.url.length > 0);
	if (keepable.length === 0) {
		new Notice(`LinkVault: no story with a link in ${file.basename}.`);
		return null;
	}
	return keepable;
}

function whenIndexed(app: App, file: TFile): Promise<void> {
	if (app.metadataCache.getFileCache(file)) return Promise.resolve();
	return new Promise((resolve, reject) => {
		const ref = app.metadataCache.on("changed", (changed) => {
			if (changed.path !== file.path) return;
			app.metadataCache.offref(ref);
			window.clearTimeout(timer);
			resolve();
		});
		const timer = window.setTimeout(() => {
			app.metadataCache.offref(ref);
			reject(new Error(`${file.path} was not indexed in time; run "Process link to KB" on it`));
		}, INDEX_WAIT_MS);
	});
}

async function createInboxNote(
	app: App,
	settings: LinkVaultSettings,
	story: DigestStory
): Promise<TFile> {
	const folder = normalizePath(settings.inboxFolder);
	const node = app.vault.getAbstractFileByPath(folder);
	if (!node) await app.vault.createFolder(folder);
	const existing = node instanceof TFolder ? node.children.map((c) => c.path) : [];
	const path = freeLinkNotePath(folder, storyNoteFileName(story.title), existing);
	if (path === null) throw new Error(`no free note name in ${settings.inboxFolder} for "${story.title}"`);
	const file = await app.vault.create(path, buildStoryNote(story));
	await whenIndexed(app, file);
	return file;
}

// Files `story` as an Inbox note; a duplicate leaves nothing behind, any other miss keeps the note.
export async function keepDigestStory(
	app: App,
	settings: LinkVaultSettings,
	story: DigestStory,
	onFiled?: (record: FilingRecord) => void,
	confirm?: Confirmer
): Promise<void> {
	const file = await createInboxNote(app, settings, story);
	const outcome = await processInboxNote(app, settings, file, onFiled, confirm);
	if (outcome.kind === "duplicate") await trashFile(app, file);
	reportOutcome(settings, outcome);
}
