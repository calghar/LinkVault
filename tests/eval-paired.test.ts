import { describe, expect, it } from "vitest";
import { score, signTestP } from "../scripts/eval/metrics";
import { armRow, compareArms, type RunRecord } from "../scripts/eval/paired";

const run = (statuses: Record<string, "correct" | "misrouted" | "declined">, expected = "N"): RunRecord => ({
	summary: {
		cases: Object.keys(statuses).length,
		stale: 0,
		correct: 0,
		misrouted: Object.values(statuses).filter((s) => s === "misrouted").length,
		declined: 0,
		declinedExpected: 0,
		sectionHits: 0,
		sectionTotal: 0,
		malformed: 0,
		callsPerLink: 3,
		promptTokens: 0,
	},
	p95LinkMs: 4000,
	cases: Object.fromEntries(
		Object.entries(statuses).map(([id, status]) => [
			id,
			{ note: null, section: null, status, expected, ms: 2000, verifyMs: 500 },
		])
	),
});

describe("signTestP", () => {
	it("is exact and two-sided", () => {
		expect(signTestP(0, 0)).toBe(1);
		expect(signTestP(6, 0)).toBeCloseTo(0.03125);
		expect(signTestP(5, 0)).toBeCloseTo(0.0625);
		expect(signTestP(3, 3)).toBe(1);
		expect(signTestP(9, 1)).toBeCloseTo(0.021484, 5);
	});
});

describe("score", () => {
	it("ranks right above unfiled above misrouted; a decline case is right when declined", () => {
		expect(score("correct", "N")).toBe(2);
		expect(score("declined", "N")).toBe(1);
		expect(score("declined", null)).toBe(2);
		expect(score("misrouted", null)).toBe(0);
	});
});

describe("compareArms", () => {
	const a = [run({ x: "misrouted", y: "correct", z: "correct" })];
	const b = [run({ x: "correct", y: "correct", z: "declined" })];

	it("counts discordant cases per direction", () => {
		const { misrouted, quality } = compareArms(a, b);
		expect(misrouted).toMatchObject({ aBetter: 0, bBetter: 1 });
		expect(quality).toMatchObject({ aBetter: 1, bBetter: 1, p: 1 });
	});

	it("takes the median score over runs", () => {
		const runs = [run({ x: "misrouted" }), run({ x: "correct" }), run({ x: "correct" })];
		expect(compareArms(runs, [run({ x: "correct" })]).misrouted).toMatchObject({ aBetter: 0, bBetter: 0 });
	});

	it("formats one table row of medians", () => {
		expect(armRow("arm", a)).toBe("| arm | 1 | 3 | 0 | 1 | 0 (0) | 0 | 3.00 | 2.00 | 4.00 | 0.50 |");
	});
});
