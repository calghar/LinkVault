import { describe, expect, it, vi } from "vitest";
import { createFakeApp } from "./fake-app";
import { BASE_FILE_NAME, buildLinksBase, ensureLinksBase } from "../src/link-notes/base";
import { createLinkNote } from "../src/link-notes/note";
import { DEFAULT_SETTINGS } from "../src/settings";

const BASE_PATH = `Links/${BASE_FILE_NAME}`;
const lines = (text: string): string[] => text.split("\n").map((l) => l.trim());
const viewNames = (text: string): string[] =>
	lines(text)
		.filter((l) => l.startsWith("name: "))
		.map((l) => JSON.parse(l.slice("name: ".length)) as string);

describe("buildLinksBase", () => {
	it("filters inFolder(folder)", () => {
		const base = buildLinksBase("Links");
		expect(lines(base)).toContain('- "file.inFolder(\\"Links\\")"');
		expect(lines(base)).toContain('- "file.ext == \\"md\\""');
		expect(lines(buildLinksBase('My "links"'))).toContain(
			'- "file.inFolder(\\"My \\\\\\"links\\\\\\"\\")"'
		);
	});

	it("unread view uses date_saved < today() - \"7d\"", () => {
		const lineList = lines(buildLinksBase("Links"));
		expect(lineList).toContain('- "status == \\"unread\\""');
		expect(lineList).toContain('- "date_saved < today() - \\"7d\\""');
	});

	it("has the three views, grouped by kb_note in the last", () => {
		const base = buildLinksBase("Links");
		expect(viewNames(base)).toEqual(["All links", "Unread over 7 days", "By KB note"]);
		expect(base.slice(base.indexOf("By KB note"))).toContain("property: note.kb_note");
	});
});

describe("ensureLinksBase", () => {
	it("creates the file when absent", async () => {
		const app = createFakeApp({});
		await ensureLinksBase(app, "Links");
		expect(app.readFile(BASE_PATH)).toBe(buildLinksBase("Links"));
	});

	it("existing file not written", async () => {
		const app = createFakeApp({ [BASE_PATH]: "my own edits" });
		const create = vi.spyOn(app.vault, "create");
		const modify = vi.spyOn(app.vault, "modify");
		await ensureLinksBase(app, "Links");
		expect(create).not.toHaveBeenCalled();
		expect(modify).not.toHaveBeenCalled();
		expect(app.readFile(BASE_PATH)).toBe("my own edits");
	});

	it("a failed create is logged and does not throw", async () => {
		const app = createFakeApp({});
		vi.spyOn(app.vault, "create").mockRejectedValue(new Error("disk full"));
		const log = vi.spyOn(globalThis.console, "error").mockImplementation(() => undefined);
		await expect(ensureLinksBase(app, "Links")).resolves.toBeUndefined();
		expect(log).toHaveBeenCalledOnce();
		log.mockRestore();
	});
});

describe("createLinkNote base hook", () => {
	const fields = {
		url: "https://a.b/c", title: "T", summary: "S", why: "", kind: "repo", field: "x", kbNote: "N",
	};
	const settings = { ...DEFAULT_SETTINGS, createLinkNotes: true };

	it("recreates a deleted base and never touches an existing one", async () => {
		const app = createFakeApp({});
		Object.assign(app.vault, { createFolder: () => Promise.resolve() });
		await createLinkNote(app, settings, fields);
		expect(app.listFiles()).toContain(BASE_PATH);

		await app.fileManager.trashFile(app.vault.getAbstractFileByPath(BASE_PATH) as never);
		await createLinkNote(app, settings, fields);
		expect(app.readFile(BASE_PATH)).toBe(buildLinksBase("Links"));
	});

	it("a failed base does not fail the link note", async () => {
		const app = createFakeApp({});
		Object.assign(app.vault, { createFolder: () => Promise.resolve() });
		const create = app.vault.create.bind(app.vault);
		vi.spyOn(app.vault, "create").mockImplementation((path, data) =>
			path.endsWith(".base") ? Promise.reject(new Error("no")) : create(path, data)
		);
		vi.spyOn(globalThis.console, "error").mockImplementation(() => undefined);
		const path = await createLinkNote(app, settings, fields);
		expect(app.listFiles()).toEqual([path]);
		vi.restoreAllMocks();
	});
});
