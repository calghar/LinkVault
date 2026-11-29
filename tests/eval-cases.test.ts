import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { EvalCase } from "../scripts/eval/metrics";

const cases = readFileSync("scripts/eval/cases.jsonl", "utf8")
	.split("\n")
	.filter((line) => line.trim() !== "")
	.map((line) => JSON.parse(line) as EvalCase);
const notes = (dir: string): string[] =>
	readdirSync(dir).filter((f) => f.endsWith(".md") && f !== "Index.md").map((f) => f.replace(/\.md$/, ""));
const kb60 = new Set(notes("scripts/eval/kb-60"));
const kb11 = notes("scripts/eval/kb");

const RAW_CONTENT_MIN_CHARS = 450;

describe("eval case mix", () => {
	it("has unique ids and invented example.test urls", () => {
		expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
		for (const c of cases) expect(c.url).toMatch(/^https:\/\/([a-z-]+\.)*example\.test\//);
	});

	it("meets the Phase 1 mix", () => {
		const routable = cases.filter((c) => c.expectedNote !== null);
		expect(cases.length).toBeGreaterThanOrEqual(40);
		expect(routable.length).toBeGreaterThanOrEqual(30);
		expect(cases.length - routable.length).toBeGreaterThanOrEqual(10);
		expect(cases.filter((c) => c.content.length >= RAW_CONTENT_MIN_CHARS).length).toBeGreaterThanOrEqual(15);
		for (const c of routable) expect(kb60.has(c.expectedNote ?? "")).toBe(true);
	});

	it("has at least 10 near-neighbour pairs whose partners exist and route elsewhere", () => {
		const byId = new Map(cases.map((c) => [c.id, c]));
		const pairs = cases.filter((c) => c.pairWith !== undefined);
		expect(pairs.length).toBeGreaterThanOrEqual(10);
		for (const c of pairs) {
			const partner = byId.get(c.pairWith ?? "");
			expect(partner?.expectedNote).toBeTruthy();
			expect(partner?.expectedNote).not.toBe(c.expectedNote);
		}
	});
});

describe("eval knowledge bases", () => {
	it("kb-60 holds 60 notes including every kb note", () => {
		expect(kb60.size).toBe(60);
		for (const n of kb11) expect(kb60.has(n)).toBe(true);
	});

	it("kb-8 holds 8 kb notes", () => {
		const kb8 = notes("scripts/eval/kb-8");
		expect(kb8).toHaveLength(8);
		for (const n of kb8) expect(kb11).toContain(n);
	});

	it("every kb-60 note carries a description line and two sections", () => {
		for (const n of kb60) {
			const text = readFileSync(`scripts/eval/kb-60/${n}.md`, "utf8");
			expect(text).toMatch(/^\[\[Index\]\] → \S/m);
			expect(text.match(/^## /gm)?.length ?? 0).toBeGreaterThanOrEqual(2);
		}
	});
});
