import { describe, expect, it } from "vitest";
import { createFakeApp } from "./fake-app";
import { isInsideFolder, validateLinkNotesFolder } from "../src/link-notes/paths";
import { DEFAULT_SETTINGS } from "../src/settings";
import { findDuplicate, getKBFiles } from "../src/vault";

const folderOf = (linkNotesFolder: string) => ({ ...DEFAULT_SETTINGS, linkNotesFolder });

describe("validateLinkNotesFolder", () => {
	it("accepts sibling folder", () => {
		expect(validateLinkNotesFolder(folderOf("Links"))).toBeNull();
	});

	it("rejects folder inside kbFolder", () => {
		expect(validateLinkNotesFolder(folderOf("Knowledge Base/Links"))).toMatch(/KB folder/);
	});

	it("rejects case variant of inboxFolder", () => {
		expect(validateLinkNotesFolder(folderOf("INBOX"))).toMatch(/inbox folder/);
	});

	it("rejects empty", () => {
		expect(validateLinkNotesFolder(folderOf("  /"))).toMatch(/empty/);
	});

	it("rejects a parent of the KB folder", () => {
		const settings = { ...folderOf("Notes"), kbFolder: "Notes/KB" };
		expect(validateLinkNotesFolder(settings)).toMatch(/contain/);
	});
});

describe("isInsideFolder", () => {
	it("Linksx is not inside Links", () => {
		expect(isInsideFolder("Linksx/a.md", "Links")).toBe(false);
		expect(isInsideFolder("links/sub/a.md", "Links/")).toBe(true);
		expect(isInsideFolder("Links/a.md", "")).toBe(false);
	});
});

describe("link notes folder exclusion", () => {
	const LINK_NOTE = "Knowledge Base/Links/2026-11-29 Saved.md";
	const files = {
		"Knowledge Base/AI-Security.md": "# AI\n",
		[LINK_NOTE]: "[Source](https://example.com/a)\n",
	};
	const on = { ...folderOf("Knowledge Base/Links"), createLinkNotes: true };
	const paths = (s: typeof on) => getKBFiles(createFakeApp(files), s).map((f) => f.path);

	it("is off by default", () => {
		expect(paths(DEFAULT_SETTINGS)).toContain(LINK_NOTE);
	});

	it("skips link notes when on", async () => {
		expect(paths(on)).toEqual(["Knowledge Base/AI-Security.md"]);
		const app = createFakeApp(files);
		expect(await findDuplicate(app, DEFAULT_SETTINGS, "https://example.com/a")).not.toBeNull();
		expect(await findDuplicate(app, on, "https://example.com/a")).toBeNull();
	});
});
