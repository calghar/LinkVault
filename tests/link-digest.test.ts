import { beforeEach, describe, expect, it } from "vitest";
import type LinkVaultPluginType from "../src/main";
import { createFakeApp } from "./fake-app";
import { noticeLog, resetNotices } from "./obsidian.stub";
import { DIGEST_BEGIN, DIGEST_FILE, buildDigestBody } from "../src/link-notes/digest";
import { localDate } from "../src/link-notes/note";

// Explicit .ts: a stale gitignored src/main.js would otherwise shadow main.ts under vitest.
const MAIN_MODULE = "../src/main.ts";
const { default: PluginClass } = (await import(/* @vite-ignore */ MAIN_MODULE)) as {
	default: typeof LinkVaultPluginType;
};

const TODAY = "2026-11-29";
const note = (name: string, dateSaved: string, kbNote = "Cloud-Security") => ({
	path: `Links/${name}.md`, dateSaved, kbNote,
});

describe("buildDigestBody", () => {
	it("7-day window inclusive", () => {
		const body = buildDigestBody(
			[note("edge", "2026-11-22"), note("today", TODAY), note("old", "2026-11-21"), note("future", "2026-11-30")],
			TODAY
		);
		expect(body).toContain("[[edge]]");
		expect(body).toContain("[[today]]");
		expect(body).not.toContain("[[old]]");
		expect(body).not.toContain("[[future]]");
	});

	it("grouped by kb_note", () => {
		const body = buildDigestBody(
			[note("a", "2026-11-27"), note("b", "2026-11-28", "AI-Security"), note("c", "2026-11-29"), note("d", TODAY, "")],
			TODAY
		);
		expect(body).toBe(
			[
				"### [[AI-Security]]\n- [[b]] (2026-11-28)",
				"### [[Cloud-Security]]\n- [[c]] (2026-11-29)\n- [[a]] (2026-11-27)",
				"### No KB note\n- [[d]] (2026-11-29)",
			].join("\n\n")
		);
	});

	it("empty week message", () => {
		expect(buildDigestBody([], TODAY)).toMatch(/^_No link notes saved in the last 7 days\._$/);
		expect(buildDigestBody([note("old", "2026-01-01")], TODAY)).toMatch(/^_No link notes/);
	});
});

describe("build-link-digest command", () => {
	const linkNote = (dateSaved: string) =>
		`---\ndate_saved: ${dateSaved}\nkb_note: "[[Cloud-Security]]"\n---\nbody\n`;

	async function run(files: Record<string, string>) {
		const app = createFakeApp(files);
		const plugin = new PluginClass(app, {} as never);
		await plugin.onload();
		const commands = (plugin as unknown as { commands: { id: string; callback: () => Promise<void> }[] }).commands;
		const digest = commands.find((c) => c.id === "build-link-digest");
		return { app, run: () => digest?.callback() };
	}

	beforeEach(resetNotices);

	it("creates the file, then keeps text typed outside the region on rerun", async () => {
		const files = { "Links/recent.md": linkNote(localDate(new Date())), "Links/old.md": linkNote("2000-01-01") };
		const { app, run: rerun } = await run(files);
		await rerun();
		const first = app.readFile(DIGEST_FILE);
		expect(first.startsWith(DIGEST_BEGIN)).toBe(true);
		expect(first).toContain("[[recent]]");
		expect(first).not.toContain("[[old]]");

		await app.vault.modify(app.vault.getAbstractFileByPath(DIGEST_FILE) as never, `My notes\n\n${first}\nafter\n`);
		await rerun();
		expect(app.readFile(DIGEST_FILE)).toBe(`My notes\n\n${first}\nafter\n`);
		expect(app.listFiles().filter((p) => !(p in files))).toEqual([DIGEST_FILE]);
	});

	it("malformed markers write nothing", async () => {
		const broken = `Mine\n${DIGEST_BEGIN}\nno end marker\n`;
		const { app, run: rerun } = await run({ "Links/recent.md": linkNote(TODAY), [DIGEST_FILE]: broken });
		await rerun();
		expect(app.readFile(DIGEST_FILE)).toBe(broken);
		expect(noticeLog.join()).toContain("malformed");
	});
});
