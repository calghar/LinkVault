import { describe, expect, it } from "vitest";
import {
	classify,
	compareResults,
	diffBaseline,
	hashPrompt,
	isMalformed,
	percentile,
	staleReason,
	summarize,
	type CaseResult,
	type EvalCase,
} from "../scripts/eval/metrics";
import { DEFAULT_SETTINGS } from "../src/settings";

const ROUTABLE: EvalCase = {
	id: "routable",
	title: "t",
	url: "https://example.test/1",
	content: "",
	expectedNote: "Alpha",
	expectedSection: "Basics",
};
const DECLINE: EvalCase = { ...ROUTABLE, id: "decline", expectedNote: null };

const KB = new Set(["Alpha", "Beta"]);

describe("classify", () => {
	it("splits correct, misrouted and declined", () => {
		expect(classify(ROUTABLE, { note: "Alpha", section: "Basics" }, KB)).toBe("correct");
		expect(classify(ROUTABLE, { note: "Beta", section: "Basics" }, KB)).toBe("misrouted");
		expect(classify(DECLINE, { note: "Alpha", section: "Basics" }, KB)).toBe("misrouted");
		expect(classify(DECLINE, { note: null, section: null }, KB)).toBe("declined");
	});

	it("counts a link filed into a new note as declined, not misrouted", () => {
		expect(classify(ROUTABLE, { note: "Gamma", section: "Basics" }, KB)).toBe("declined");
		expect(classify(DECLINE, { note: "Gamma", section: "Basics" }, KB)).toBe("declined");
	});
});

describe("staleReason", () => {
	const prompts = ["p1", "p2"];
	const steps = prompts.map((p) => ({ hash: hashPrompt(p), reply: "r" }));

	it("accepts matching hashes and unsent records", () => {
		expect(staleReason(prompts, steps)).toBeNull();
		expect(staleReason(["p1"], steps)).toBeNull();
	});

	it("flags a changed prompt, an unrecorded step and a missing file", () => {
		expect(staleReason(["p1", "changed"], steps)).toBe("step 2 prompt changed");
		expect(staleReason(["p1", "p2", "p3"], steps)).toBe("step 3 has no stored reply");
		expect(staleReason(prompts, undefined)).toBe("no stored replies");
	});
});

describe("summarize and diffBaseline", () => {
	const result = (c: EvalCase, note: string | null, section: string | null, stale: string | null) =>
		({ case: c, outcome: { note, section }, prompts: ["abcd"], replies: ["x"], stale }) satisfies CaseResult;
	const results = [
		result(ROUTABLE, "Alpha", "Basics", null),
		result(DECLINE, null, null, null),
		result({ ...ROUTABLE, id: "old" }, "Beta", null, "step 1 prompt changed"),
	];

	it("leaves stale cases out of the totals", () => {
		expect(summarize(results, KB)).toMatchObject({
			cases: 2,
			stale: 1,
			correct: 1,
			misrouted: 0,
			declined: 1,
			declinedExpected: 1,
			sectionHits: 1,
			sectionTotal: 1,
			callsPerLink: 1,
			promptTokens: 2,
		});
	});

	it("diffs only non-stale cases against the baseline", () => {
		const baseline = {
			routable: { note: "Alpha", section: "Basics" },
			decline: { note: null, section: null },
			old: { note: "Gamma", section: null },
		};
		expect(diffBaseline(results, baseline)).toEqual([]);
		expect(diffBaseline(results, { ...baseline, routable: { note: "Beta", section: null } })).toEqual(["routable"]);
	});
});

describe("percentile", () => {
	const ms = [90, 10, 50, 30, 70, 20, 80, 40, 60, 100];

	it("takes the nearest rank of an unsorted list", () => {
		expect(percentile(ms, 50)).toBe(50);
		expect(percentile(ms, 95)).toBe(100);
	});

	it("handles one element and an empty list", () => {
		expect(percentile([7], 50)).toBe(7);
		expect(percentile([7], 95)).toBe(7);
		expect(percentile([], 50)).toBeNaN();
	});
});

describe("compareResults", () => {
	const at = (note: string | null, section: string | null) => ({ outcome: { note, section } });

	it("lists flipped, section-changed and one-sided cases, and ignores equal ones", () => {
		const a = { same: at("Alpha", "Basics"), flip: at("Alpha", "Basics"), sec: at("Alpha", "Basics"), gone: at(null, null) };
		const b = { same: at("Alpha", "Basics"), flip: at("Beta", "Basics"), sec: at("Alpha", "Other"), extra: at(null, null) };
		expect(compareResults(a, b)).toEqual([
			{ id: "flip", a: "Alpha > Basics", b: "Beta > Basics" },
			{ id: "sec", a: "Alpha > Basics", b: "Alpha > Other" },
			{ id: "gone", a: "Inbox", b: "(missing)" },
			{ id: "extra", a: "(missing)", b: "Inbox" },
		]);
		expect(compareResults(a, a)).toEqual([]);
	});
});

describe("isMalformed", () => {
	const fileMatch = DEFAULT_SETTINGS.fileMatchPrompt;
	const extract = DEFAULT_SETTINGS.extractPrompt;

	it("checks JSON steps and match steps by their form", () => {
		expect(isMalformed(extract, "no json here")).toBe(true);
		expect(isMalformed(extract, '{"title":"a"}')).toBe(false);
		expect(isMalformed(fileMatch, "Alpha")).toBe(true);
		expect(isMalformed(fileMatch, "match: Alpha")).toBe(false);
		expect(isMalformed("unknown prompt", "anything")).toBe(false);
	});
});
