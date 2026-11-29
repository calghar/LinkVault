import { score, signTestP, type Status, type summarize } from "./metrics";

export interface RunCase {
	note: string | null;
	section: string | null;
	status: Status;
	expected: string | null;
	ms: number;
	verifyMs: number;
}

export interface RunRecord {
	summary: ReturnType<typeof summarize>;
	p95LinkMs: number;
	cases: Record<string, RunCase>;
}

export interface ResultsFile {
	perRun: RunRecord[];
}

// Lower median, so an even run count never rounds a case up.
const median = (values: number[]): number =>
	[...values].sort((x, y) => x - y)[Math.floor((values.length - 1) / 2)];

export const armRuns = (files: ResultsFile[]): RunRecord[] => files.flatMap((f) => f.perRun);

const caseScores = (runs: RunRecord[]): Record<string, number> =>
	Object.fromEntries(
		Object.keys(runs[0].cases).map((id) => [
			id,
			median(runs.map((r) => score(r.cases[id].status, r.cases[id].expected))),
		])
	);

const seconds = (ms: number): string => (ms / 1000).toFixed(2);

export const ARM_HEADER =
	"| arm | runs | cases | correct | misrouted | declined (expected) | malformed | calls/link | mean s/link | p95 s/link | added s/link |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |";

type SummaryKey = "cases" | "correct" | "misrouted" | "declined" | "declinedExpected" | "malformed" | "callsPerLink";

// Median over runs of one summary metric, or of the per-link mean of a latency field.
const summaryMedian = (runs: RunRecord[], key: SummaryKey): number => median(runs.map((r) => r.summary[key]));
const latencyMedian = (runs: RunRecord[], key: "ms" | "verifyMs"): number =>
	median(
		runs.map((r) => {
			const cases = Object.values(r.cases);
			return cases.reduce((sum, c) => sum + c[key], 0) / cases.length;
		})
	);

// Markdown row of per-metric medians over the arm's runs.
export function armRow(label: string, runs: RunRecord[]): string {
	const cells = [
		label,
		runs.length,
		summaryMedian(runs, "cases"),
		summaryMedian(runs, "correct"),
		summaryMedian(runs, "misrouted"),
		`${summaryMedian(runs, "declined")} (${summaryMedian(runs, "declinedExpected")})`,
		summaryMedian(runs, "malformed"),
		summaryMedian(runs, "callsPerLink").toFixed(2),
		seconds(latencyMedian(runs, "ms")),
		seconds(median(runs.map((r) => r.p95LinkMs))),
		seconds(latencyMedian(runs, "verifyMs")),
	];
	return `| ${cells.join(" | ")} |`;
}

export interface SignResult {
	aBetter: number;
	bBetter: number;
	p: number;
}

const tally = (aBetter: number, bBetter: number): SignResult => ({ aBetter, bBetter, p: signTestP(aBetter, bBetter) });

// Per-case median score over each arm's runs. misrouted: cases only one arm misroutes.
// quality: cases where one arm scores higher.
export function compareArms(a: RunRecord[], b: RunRecord[]): { misrouted: SignResult; quality: SignResult } {
	const sa = caseScores(a);
	const sb = caseScores(b);
	const tallies = { aMis: 0, bMis: 0, aHigher: 0, bHigher: 0 };
	for (const id of Object.keys(sa).filter((k) => k in sb)) {
		if (sa[id] === 0 && sb[id] !== 0) tallies.aMis++;
		if (sb[id] === 0 && sa[id] !== 0) tallies.bMis++;
		if (sa[id] > sb[id]) tallies.aHigher++;
		if (sb[id] > sa[id]) tallies.bHigher++;
	}
	return {
		misrouted: tally(tallies.bMis, tallies.aMis),
		quality: tally(tallies.aHigher, tallies.bHigher),
	};
}

export function pairedReport(labelA: string, a: RunRecord[], labelB: string, b: RunRecord[]): string {
	const { misrouted, quality } = compareArms(a, b);
	const line = (name: string, r: SignResult) =>
		`${name}: ${labelA} better in ${r.aBetter}, ${labelB} better in ${r.bBetter}, exact two-sided p = ${r.p.toFixed(4)} (${r.p < 0.05 ? "significant" : "no measured difference"})`;
	return [
		ARM_HEADER,
		armRow(labelA, a),
		armRow(labelB, b),
		"",
		line("misrouted (headline)", misrouted),
		line("overall quality", quality),
	].join("\n");
}
