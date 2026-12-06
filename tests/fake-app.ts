import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
/* eslint-disable no-unused-vars -- type-position parameter names */
import type { App } from "obsidian";
// By path, not "obsidian": vitest aliases that name to this same file, tsc does not.
import { TFile, TFolder } from "./obsidian.stub";

const FIXTURE_VAULT_DIR = fileURLToPath(
	new URL("./fixtures/vault", import.meta.url)
);

export type FakeApp = App & {
	readFile(path: string): string;
	listFiles(): string[];
	setActive(path: string | null): void;
	// Opens the active file in a Markdown view with the cursor at line, ch (0-based).
	setCursor(line: number, ch: number, mode?: "source" | "preview"): void;
	// The cache of `path` reads as null until finishIndex fires "changed" for it.
	deferIndex(path: string): void;
	finishIndex(path: string): void;
	indexListeners(): number;
	trashed: string[];
};

interface FakeLink {
	link: string;
	original: string;
	position: { start: FakeLoc; end: FakeLoc };
}
interface FakeLoc {
	line: number;
	col: number;
	offset: number;
}

// Wikilinks, not embeds, with their position as Obsidian's link cache reports it.
function parseLinks(text: string): FakeLink[] {
	const links: FakeLink[] = [];
	let offset = 0;
	for (const [line, content] of text.split("\n").entries()) {
		for (const m of content.matchAll(/(!?)\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)) {
			if (m[1] === "!") continue;
			const col = m.index;
			const end = col + m[0].length;
			links.push({
				link: m[2],
				original: m[0],
				position: {
					start: { line, col, offset: offset + col },
					end: { line, col: end, offset: offset + end },
				},
			});
		}
		offset += content.length + 1;
	}
	return links;
}

// Reads every .md file under `dir` into a path -> text map with "/" separators.
export function loadFixtureVault(dir = FIXTURE_VAULT_DIR): Record<string, string> {
	const files: Record<string, string> = {};
	for (const rel of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
		if (rel.endsWith(".md") && statSync(join(dir, rel)).isFile()) {
			files[rel.split("\\").join("/")] = readFileSync(join(dir, rel), "utf8");
		}
	}
	return files;
}

function parseFrontmatter(text: string): Record<string, string> | undefined {
	const match = /^---\n([\s\S]*?)\n---/.exec(text);
	if (!match) return undefined;
	const fm: Record<string, string> = {};
	for (const line of match[1].split("\n")) {
		const kv = /^([\w-]+):\s*(.*)$/.exec(line);
		if (kv) fm[kv[1]] = kv[2].replace(/^"(.*)"$/, "$1");
	}
	return fm;
}

export function createFakeApp(files: Record<string, string>): FakeApp {
	const text = new Map<string, string>();
	const nodes = new Map<string, TFile | TFolder>();
	const trashed: string[] = [];
	let active: TFile | null = null;
	let view: unknown = null;
	const deferred = new Set<string>();
	const changed = new Set<(file: TFile) => void>();
	// Logical clock: every create, modify and process gets a new, larger mtime.
	let clock = 0;
	const touch = (file: TFile): void => void (file.stat.mtime = ++clock);

	function folderFor(path: string): TFolder | null {
		const dir = path.split("/").slice(0, -1).join("/");
		if (dir === "") return null;
		const known = nodes.get(dir);
		if (known instanceof TFolder) return known;
		const folder = new TFolder(dir);
		folder.parent = folderFor(dir);
		folder.parent?.children.push(folder);
		nodes.set(dir, folder);
		return folder;
	}

	function add(path: string, content: string): TFile {
		const file = new TFile(path);
		touch(file);
		file.parent = folderFor(path);
		file.parent?.children.push(file);
		nodes.set(path, file);
		text.set(path, content);
		return file;
	}

	function remove(path: string): void {
		const node = nodes.get(path);
		if (node?.parent) {
			node.parent.children = node.parent.children.filter((c) => c !== node);
		}
		nodes.delete(path);
		text.delete(path);
	}

	function read(file: TFile): string {
		const content = text.get(file.path);
		if (content === undefined) throw new Error(`ENOENT: ${file.path}`);
		return content;
	}

	for (const [path, content] of Object.entries(files)) add(path, content);

	const markdownFiles = (): TFile[] =>
		[...nodes.values()].filter(
			(n): n is TFile => n instanceof TFile && n.extension === "md"
		);

	const app = {
		vault: {
			cachedRead: (file: TFile) => Promise.resolve(read(file)),
			read: (file: TFile) => Promise.resolve(read(file)),
			create: (path: string, content: string) => {
				if (nodes.has(path)) {
					return Promise.reject(new Error("File already exists."));
				}
				return Promise.resolve(add(path, content));
			},
			createFolder: (path: string) => {
				folderFor(`${path}/x`);
				return Promise.resolve();
			},
			modify: (file: TFile, content: string) => {
				read(file);
				text.set(file.path, content);
				touch(file);
				return Promise.resolve();
			},
			// Sync fn, as in Obsidian; the new text is committed only if fn returns.
			process: (file: TFile, fn: (data: string) => string) =>
				// The executor runs synchronously and turns a throw from fn into a rejection.
				new Promise<string>((resolve) => {
					const next = fn(read(file));
					text.set(file.path, next);
					touch(file);
					resolve(next);
				}),
			getAbstractFileByPath: (path: string) => nodes.get(path) ?? null,
			getMarkdownFiles: markdownFiles,
		},
		metadataCache: {
			getFileCache: (file: TFile) => {
				if (deferred.has(file.path)) return null;
				const content = read(file);
				const frontmatter = parseFrontmatter(content);
				const links = parseLinks(content);
				if (!frontmatter && links.length === 0) return null;
				return { ...(frontmatter && { frontmatter }), ...(links.length > 0 && { links }) };
			},
			// Exact vault path first, then the first note with that basename.
			getFirstLinkpathDest: (linkpath: string) => {
				const exact = nodes.get(`${linkpath}.md`) ?? nodes.get(linkpath);
				if (exact instanceof TFile) return exact;
				return markdownFiles().find((f) => f.basename === linkpath) ?? null;
			},
			// Only "changed" is ever fired; the handler is its own event ref.
			on: (_name: string, handler: (file: TFile) => void) => {
				changed.add(handler);
				return handler;
			},
			offref: (handler: (file: TFile) => void) => void changed.delete(handler),
		},
		workspace: {
			getActiveFile: () => active,
			getActiveViewOfType: () => view,
		},
		fileManager: {
			trashFile: (file: TFile) => {
				trashed.push(file.path);
				remove(file.path);
				return Promise.resolve();
			},
		},
		secretStorage: (() => {
			const secrets = new Map<string, string>();
			return {
				getSecret: (id: string) => secrets.get(id) ?? null,
				setSecret: (id: string, value: string) => void secrets.set(id, value),
			};
		})(),
		readFile: (path: string) => {
			const content = text.get(path);
			if (content === undefined) throw new Error(`ENOENT: ${path}`);
			return content;
		},
		listFiles: () => [...text.keys()].sort(),
		setActive: (path: string | null) => {
			const node = path === null ? null : nodes.get(path);
			if (path !== null && !(node instanceof TFile)) {
				throw new Error(`No such file: ${path}`);
			}
			active = node instanceof TFile ? node : null;
			view = null;
		},
		setCursor: (line: number, ch: number, mode: "source" | "preview" = "source") => {
			const file = active;
			if (!file) throw new Error("No active file");
			view = {
				file,
				getMode: () => mode,
				editor: { getCursor: () => ({ line, ch }), getValue: () => read(file) },
			};
		},
		deferIndex: (path: string) => void deferred.add(path),
		finishIndex: (path: string) => {
			deferred.delete(path);
			const file = nodes.get(path);
			if (file instanceof TFile) for (const handler of [...changed]) handler(file);
		},
		indexListeners: () => changed.size,
		trashed,
	};
	return app as unknown as FakeApp;
}
