import { describe, it, expect } from "vitest";
import { createFakeApp, loadFixtureVault } from "./fake-app";
import { findDuplicate, getKBFiles, resolveMatch } from "../src/vault";
import { DEFAULT_SETTINGS } from "../src/settings";
import type { LinkVaultSettings } from "../src/settings";

const KB = DEFAULT_SETTINGS.kbFolder;

function kbPaths(
	files: Record<string, string>,
	overrides: Partial<LinkVaultSettings> = {}
): string[] {
	const settings = { ...DEFAULT_SETTINGS, ...overrides };
	return getKBFiles(createFakeApp(files), settings)
		.map((f) => f.path)
		.sort();
}

describe("getKBFiles", () => {
	it("is recursive under kbFolder", () => {
		expect(
			kbPaths({
				[`${KB}/A.md`]: "",
				[`${KB}/sub/B.md`]: "",
				[`${KB}/sub/deep/C.md`]: "",
			})
		).toEqual([`${KB}/A.md`, `${KB}/sub/B.md`, `${KB}/sub/deep/C.md`]);
	});

	it("skips non-markdown files and files outside kbFolder", () => {
		expect(
			kbPaths({
				[`${KB}/A.md`]: "",
				[`${KB}/pic.png`]: "",
				[`${KB}/notes.txt`]: "",
				"Inbox/B.md": "",
				"Other/C.md": "",
			})
		).toEqual([`${KB}/A.md`]);
	});

	it("excludes indexFile case-insensitively, in any subfolder", () => {
		expect(
			kbPaths({
				[`${KB}/A.md`]: "",
				[`${KB}/Index.md`]: "",
				[`${KB}/sub/INDEX.md`]: "",
			})
		).toEqual([`${KB}/A.md`]);
	});

	it("excludes kbIndexExclusions entries, trimmed and case-insensitive", () => {
		const files = {
			[`${KB}/A.md`]: "",
			[`${KB}/Skip Me.md`]: "",
			[`${KB}/sub/also skip.md`]: "",
			[`${KB}/Knowledge Base Index.md`]: "",
		};
		expect(kbPaths(files, { kbIndexExclusions: " Skip ME , Also Skip,," })).toEqual([
			`${KB}/A.md`,
			`${KB}/Knowledge Base Index.md`,
		]);
		expect(kbPaths(files)).toEqual([
			`${KB}/A.md`,
			`${KB}/Skip Me.md`,
			`${KB}/sub/also skip.md`,
		]);
	});

	it("keeps the index file when indexFile is blank", () => {
		expect(
			kbPaths({ [`${KB}/Index.md`]: "", [`${KB}/A.md`]: "" }, { indexFile: " " })
		).toEqual([`${KB}/A.md`, `${KB}/Index.md`]);
	});

	it("returns an empty list when the folder is missing", () => {
		expect(kbPaths({ "Inbox/A.md": "" })).toEqual([]);
	});

	it("returns an empty list when kbFolder names a file", () => {
		expect(kbPaths({ [KB]: "" })).toEqual([]);
	});

	it("looks the folder up case-sensitively", () => {
		const files = { [`${KB}/A.md`]: "" };
		expect(kbPaths(files, { kbFolder: KB.toLowerCase() })).toEqual([]);
		expect(kbPaths(files, { kbFolder: KB })).toEqual([`${KB}/A.md`]);
	});

	it("lists the fixture vault notes minus Index", () => {
		expect(kbPaths(loadFixtureVault())).toEqual([
			`${KB}/AI-Security.md`,
			`${KB}/Cloud-Security.md`,
			`${KB}/MCP-Security.md`,
			`${KB}/Tools-Resources.md`,
		]);
	});
});

describe("findDuplicate", () => {
	const link = (url: string): string => `| t | [Link](${url}) | k |`;

	function find(files: Record<string, string>, url: string) {
		return findDuplicate(createFakeApp(files), DEFAULT_SETTINGS, url);
	}

	it("returns the holding file for a URL that normalises equal", async () => {
		const hit = await find(
			{
				[`${KB}/A.md`]: link("https://other.example/x"),
				[`${KB}/B.md`]: link("https://EXAMPLE.com/Post/"),
			},
			"  https://example.com/Post "
		);
		expect(hit?.path).toBe(`${KB}/B.md`);
	});

	it("scans subfolders", async () => {
		const hit = await find(
			{ [`${KB}/sub/deep/C.md`]: link("https://example.com/p") },
			"https://example.com/p"
		);
		expect(hit?.path).toBe(`${KB}/sub/deep/C.md`);
	});

	it("returns null on a miss", async () => {
		const hit = await find(
			{ [`${KB}/A.md`]: link("https://example.com/a") },
			"https://example.com/b"
		);
		expect(hit).toBeNull();
	});

	it("treats a differing query string as a different URL", async () => {
		const hit = await find(
			{ [`${KB}/A.md`]: link("https://example.com/a?x=1") },
			"https://example.com/a?x=2"
		);
		expect(hit).toBeNull();
	});

	it("ignores an empty [Link]() and returns null for an empty URL", async () => {
		const files = { [`${KB}/A.md`]: "| t | [Link]() | k |" };
		expect(await find(files, "")).toBeNull();
		expect(await find(files, "   ")).toBeNull();
		expect(await find(files, "https://example.com/a")).toBeNull();
	});

	it("does not scan the index file", async () => {
		const hit = await find(
			{ [`${KB}/Index.md`]: link("https://example.com/a") },
			"https://example.com/a"
		);
		expect(hit).toBeNull();
	});

	it("returns null when kbFolder is missing", async () => {
		expect(await find({ "Inbox/A.md": link("https://example.com/a") }, "https://example.com/a")).toBeNull();
	});
});

describe("resolveMatch", () => {
	const items = ["Cloud-Security", "AI-Security"];

	it("returns the candidate for a case-insensitive match", () => {
		expect(resolveMatch("ai-security", items)).toBe("AI-Security");
		expect(resolveMatch("  CLOUD-SECURITY\n", items)).toBe("Cloud-Security");
	});

	it("returns null on a miss", () => {
		expect(resolveMatch("MCP-Security", items)).toBeNull();
		expect(resolveMatch("", items)).toBeNull();
		expect(resolveMatch("ai-security", [])).toBeNull();
	});

	it("does not match on a substring", () => {
		expect(resolveMatch("AI-Security notes", items)).toBeNull();
		expect(resolveMatch("Security", items)).toBeNull();
	});
});
