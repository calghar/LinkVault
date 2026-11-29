/* eslint-disable no-unused-vars -- type-position parameter names */
import { beforeEach, describe, expect, it } from "vitest";
import { createFakeApp, type FakeApp } from "./fake-app";
import { noticeLog, resetNotices, type TFile } from "./obsidian.stub";
import { markActiveRead, markRead, openRandomUnread, pickRandomUnread } from "../src/link-notes/status";
import { DEFAULT_SETTINGS } from "../src/settings";

type Fm = Record<string, unknown>;
const FM: Record<string, Fm | undefined> = {
	a: { status: "unread" },
	b: { status: "read" },
	c: { status: "unread" },
	d: {},
	e: undefined,
	f: { status: 1 },
	g: { status: "unread" },
};
const getFm = (name: string): Fm | undefined => FM[name];
const NAMES = Object.keys(FM);

describe("pickRandomUnread", () => {
	it("picks only unread", () => {
		for (let i = 0; i < 20; i++) {
			expect(["a", "c", "g"]).toContain(pickRandomUnread(NAMES, getFm, () => i / 20));
		}
	});

	it("none gives null", () => {
		expect(pickRandomUnread([], getFm, () => 0)).toBeNull();
		expect(pickRandomUnread(["b", "d", "e", "f"], getFm, () => 0)).toBeNull();
	});

	it("rng 0 and 0.999 bounds", () => {
		expect(pickRandomUnread(NAMES, getFm, () => 0)).toBe("a");
		expect(pickRandomUnread(NAMES, getFm, () => 0.999)).toBe("g");
	});
});

describe("commands on a fake vault", () => {
	const NOTE = "Links/2026-11-29 One.md";
	const OTHER = "Knowledge Base/Cloud-Security.md";
	let app: FakeApp;
	let opened: string[];
	let frontMatter: Fm;

	function setup(files: Record<string, string>): void {
		app = createFakeApp(files);
		opened = [];
		frontMatter = { url: "u", status: "unread", kb_note: "[[X]]" };
		Object.assign(app.workspace, {
			getLeaf: () => ({ openFile: (f: TFile) => Promise.resolve(void opened.push(f.path)) }),
		});
		Object.assign(app.fileManager, {
			processFrontMatter: (_f: TFile, fn: (fm: Fm) => void) => Promise.resolve(fn(frontMatter)),
		});
	}

	beforeEach(resetNotices);

	it("open opens an unread link note and ignores notes outside the folder", async () => {
		setup({
			[NOTE]: "---\nstatus: unread\n---\n",
			"Links/read.md": "---\nstatus: read\n---\n",
			"Other/moved.md": "---\nstatus: unread\n---\n",
		});
		await openRandomUnread(app, DEFAULT_SETTINGS);
		expect(opened).toEqual([NOTE]);
		expect(noticeLog).toEqual([]);
	});

	it("open with none unread shows a Notice and opens nothing", async () => {
		setup({ "Links/read.md": "---\nstatus: read\n---\n", "Other/moved.md": "---\nstatus: unread\n---\n" });
		await openRandomUnread(app, DEFAULT_SETTINGS);
		expect(opened).toEqual([]);
		expect(noticeLog).toHaveLength(1);
	});

	it("mark sets status read and changes no other property", async () => {
		setup({ [NOTE]: "---\nstatus: unread\n---\n" });
		app.setActive(NOTE);
		await markActiveRead(app, DEFAULT_SETTINGS);
		expect(frontMatter).toEqual({ url: "u", status: "read", kb_note: "[[X]]" });
		expect(noticeLog).toEqual([]);
	});

	it("mark outside the folder or with no active file writes nothing", async () => {
		setup({ [OTHER]: "# x\n" });
		await markActiveRead(app, DEFAULT_SETTINGS);
		app.setActive(OTHER);
		await markActiveRead(app, DEFAULT_SETTINGS);
		expect(frontMatter.status).toBe("unread");
		expect(noticeLog).toHaveLength(2);
	});

	it("markRead edits only status", async () => {
		setup({ [NOTE]: "x" });
		await markRead(app, app.vault.getAbstractFileByPath(NOTE) as never);
		expect(frontMatter.status).toBe("read");
	});
});
