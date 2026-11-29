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
	trashed: string[];
};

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
				const frontmatter = parseFrontmatter(read(file));
				return frontmatter ? { frontmatter } : null;
			},
		},
		workspace: { getActiveFile: () => active },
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
		},
		trashed,
	};
	return app as unknown as FakeApp;
}
