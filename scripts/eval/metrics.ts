import { createHash } from "node:crypto";
import { extractJSON } from "../../src/processor";
import { DEFAULT_SETTINGS } from "../../src/settings";

export interface EvalCase {
	id: string;
	title: string;
	url: string;
	content: string;
	expectedNote: string | null;
	expectedSection?: string | null;
	// Id of a case routed to a neighbouring note: the two form one near-neighbour pair.
	pairWith?: string;
}

export interface Outcome {
	note: string | null;
	section: string | null;
}

export interface StoredStep {
	hash: string;
	reply: string;
}

export interface CaseResult {
	case: EvalCase;
	outcome: Outcome;
	prompts: string[];
	replies: string[];
	stale: string | null;
}

// declined = no existing note took the link (left in Inbox or filed into a new note): right when
// no note is expected, a miss otherwise. misrouted = filed into the wrong existing note.
export type Status = "correct" | "misrouted" | "declined";

const CHARS_PER_TOKEN = 4;

export function hashPrompt(prompt: string): string {
	return createHash("sha256").update(prompt).digest("hex");
}

export function classify(
	c: EvalCase,
	outcome: Outcome,
	kbNotes: ReadonlySet<string>
): Status {
	if (outcome.note === null || !kbNotes.has(outcome.note)) return "declined";
	return outcome.note === c.expectedNote ? "correct" : "misrouted";
}

// Stale: a sent prompt differs from its recorded hash, or has no record. Unsent records are fine,
// so editing a reply can change the flow and flip the outcome.
export function staleReason(
	prompts: string[],
	steps: StoredStep[] | undefined
): string | null {
	if (!steps) return "no stored replies";
	for (let i = 0; i < prompts.length; i++) {
		if (i >= steps.length) return `step ${i + 1} has no stored reply`;
		if (hashPrompt(prompts[i]) !== steps[i].hash) {
			return `step ${i + 1} prompt changed`;
		}
	}
	return null;
}

const JSON_STEPS = [DEFAULT_SETTINGS.extractPrompt, DEFAULT_SETTINGS.newNotePrompt];
const MATCH_STEPS = [DEFAULT_SETTINGS.fileMatchPrompt, DEFAULT_SETTINGS.sectionMatchPrompt];

export const startsLike = (prompt: string, template: string): boolean =>
	prompt.startsWith(template.split("{{")[0]);

// JSON steps need parseable JSON; match steps need MATCH:/NEW:/NONE (a bare name is malformed).
export function isMalformed(prompt: string, reply: string): boolean {
	if (JSON_STEPS.some((t) => startsLike(prompt, t))) {
		return extractJSON(reply) === null;
	}
	if (MATCH_STEPS.some((t) => startsLike(prompt, t))) {
		return !/^(MATCH:|NEW:|NONE$)/i.test(reply.trim().split("\n")[0].trim());
	}
	return false;
}

// 2 = right answer, 1 = routable link left unfiled, 0 = misrouted.
export function score(status: Status, expectedNote: string | null): 0 | 1 | 2 {
	if (status === "misrouted") return 0;
	return status === "correct" || expectedNote === null ? 2 : 1;
}

// Exact two-sided sign test on discordant cases (H0: either direction equally likely).
export function signTestP(wins: number, losses: number): number {
	const n = wins + losses;
	let term = 0.5 ** n;
	let tail = term;
	for (let i = 1; i <= Math.min(wins, losses); i++) {
		term *= (n - i + 1) / i;
		tail += term;
	}
	return Math.min(1, 2 * tail);
}

export function summarize(results: CaseResult[], kbNotes: ReadonlySet<string>) {
	const live = results.filter((r) => !r.stale);
	const count = (status: Status) =>
		live.filter((r) => classify(r.case, r.outcome, kbNotes) === status).length;
	const sectioned = live.filter(
		(r) =>
			classify(r.case, r.outcome, kbNotes) === "correct" && r.case.expectedSection != null
	);
	const tokens = live
		.flatMap((r) => r.prompts)
		.reduce((sum, p) => sum + Math.ceil(p.length / CHARS_PER_TOKEN), 0);
	const calls = live.reduce((sum, r) => sum + r.prompts.length, 0);
	return {
		cases: live.length,
		stale: results.length - live.length,
		correct: count("correct"),
		misrouted: count("misrouted"),
		declined: count("declined"),
		declinedExpected: live.filter(
			(r) => classify(r.case, r.outcome, kbNotes) === "declined" && r.case.expectedNote === null
		).length,
		sectionHits: sectioned.filter((r) => r.outcome.section === r.case.expectedSection).length,
		sectionTotal: sectioned.length,
		malformed: live.filter((r) =>
			r.replies.some((reply, i) => isMalformed(r.prompts[i] ?? "", reply))
		).length,
		callsPerLink: live.length ? calls / live.length : 0,
		promptTokens: tokens,
	};
}

// Nearest-rank percentile (p in 0..100); NaN for an empty list.
export function percentile(values: number[], p: number): number {
	if (values.length === 0) return Number.NaN;
	const sorted = [...values].sort((x, y) => x - y);
	return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

export const formatOutcome = ({ note, section }: Outcome): string =>
	note === null ? "Inbox" : `${note} > ${section ?? "?"}`;

export interface OutcomeDiff {
	id: string;
	a: string;
	b: string;
}

// Case ids whose note or section differs between two result files; a case in one file only differs.
export function compareResults(
	a: Record<string, { outcome: Outcome }>,
	b: Record<string, { outcome: Outcome }>
): OutcomeDiff[] {
	const ids = [...new Set([...Object.keys(a), ...Object.keys(b)])];
	return ids
		.map((id) => ({
			id,
			a: a[id] ? formatOutcome(a[id].outcome) : "(missing)",
			b: b[id] ? formatOutcome(b[id].outcome) : "(missing)",
		}))
		.filter((d) => d.a !== d.b);
}

// Ids of non-stale cases whose outcome differs from the baseline entry.
export function diffBaseline(
	results: CaseResult[],
	baseline: Record<string, Outcome>
): string[] {
	return results
		.filter((r) => !r.stale)
		.filter((r) => {
			const base = baseline[r.case.id];
			return base?.note !== r.outcome.note || base?.section !== r.outcome.section;
		})
		.map((r) => r.case.id);
}
