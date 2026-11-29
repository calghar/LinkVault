import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createFakeApp, loadFixtureVault, type FakeApp } from "../tests/fake-app";
import { resetNotices } from "../tests/obsidian.stub";
import { scriptLLM } from "../tests/scripted-llm";
import { processLink } from "../src/processor";
import { DEFAULT_SETTINGS } from "../src/settings";
import {
	classify,
	diffBaseline,
	staleReason,
	summarize,
	type CaseResult,
	type EvalCase,
	type Outcome,
	type StoredStep,
} from "./metrics";

const { values: flags } = parseArgs({
	options: {
		kb: { type: "string", default: "eval/kb" },
		cases: { type: "string", default: "eval/cases.jsonl" },
		model: { type: "string", default: "granite4.1-3b" },
		replies: { type: "string" },
		baseline: { type: "string", default: "eval/baseline.json" },
		"update-baseline": { type: "boolean", default: false },
	},
});
const repliesDir = flags.replies ?? `eval/replies/${flags.model}`;
const KB_DIR = DEFAULT_SETTINGS.kbFolder;
const settings = {
	...DEFAULT_SETTINGS,
	provider: "ollama" as const,
	model: flags.model,
	afterProcessing: "keep" as const,
};

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;

// Which KB note holds the URL and under which `##` section; null/null when it is still in Inbox.
function locate(app: FakeApp, url: string): Outcome {
	for (const path of app.listFiles().filter((p) => p.startsWith(`${KB_DIR}/`))) {
		const lines = app.readFile(path).split("\n");
		const row = lines.findIndex((l) => l.includes(`](${url})`));
		if (row < 0) continue;
		const heading = lines.slice(0, row).reverse().find((l) => l.startsWith("## "));
		return {
			note: path.split("/").pop()?.replace(/\.md$/, "") ?? path,
			section: heading?.slice(3).trim() ?? null,
		};
	}
	return { note: null, section: null };
}

async function runCase(c: EvalCase, kb: Record<string, string>): Promise<CaseResult> {
	const stored = `${repliesDir}/${c.id}.json`;
	const steps = existsSync(stored)
		? readJson<{ steps: StoredStep[] }>(stored).steps
		: undefined;
	const inbox = `${settings.inboxFolder}/${c.id}.md`;
	const app = createFakeApp({
		...kb,
		[inbox]: `---\ntitle: "${c.title}"\nurl: ${c.url}\n---\n\n${c.content}\n`,
	});
	app.setActive(inbox);
	const llm = scriptLLM((steps ?? []).map((s) => s.reply));
	resetNotices();
	await processLink(app, settings);
	const prompts = llm.bodies().map((b) => (JSON.parse(b) as { prompt: string }).prompt);
	return {
		case: c,
		outcome: locate(app, c.url),
		prompts,
		replies: (steps ?? []).map((s) => s.reply),
		stale: staleReason(prompts, steps),
	};
}

async function main(): Promise<number> {
	const kb = Object.fromEntries(
		Object.entries(loadFixtureVault(flags.kb)).map(([p, text]) => [`${KB_DIR}/${p}`, text])
	);
	const kbNotes = new Set(
		Object.keys(kb).map((p) => p.split("/").pop()?.replace(/\.md$/, "") ?? p)
	);
	const cases = readFileSync(flags.cases, "utf8")
		.split("\n")
		.filter((line) => line.trim() !== "")
		.map((line) => JSON.parse(line) as EvalCase);

	const results: CaseResult[] = [];
	for (const c of cases) results.push(await runCase(c, kb));

	for (const r of results) {
		const { note, section } = r.outcome;
		const where = note === null ? "Inbox" : `${note} > ${section ?? "?"}`;
		console.log(`${r.stale ? "STALE" : classify(r.case, r.outcome, kbNotes)}\t${r.case.id}\t${r.stale ?? where}`);
	}
	const s = summarize(results, kbNotes);
	console.log(
		[
			`\ncases ${s.cases} (stale ${s.stale}, left out of all totals)`,
			`correct ${s.correct}  misrouted ${s.misrouted}  declined ${s.declined} (${s.declinedExpected} expected)`,
			`correct section ${s.sectionHits}/${s.sectionTotal}`,
			`malformed reply ${s.malformed}`,
			`calls per link ${s.callsPerLink.toFixed(2)}`,
			`prompt tokens ~${s.promptTokens} (estimate: chars/4)`,
		].join("\n")
	);

	const fresh = Object.fromEntries(
		results.filter((r) => !r.stale).map((r) => [r.case.id, r.outcome])
	);
	if (flags["update-baseline"]) {
		const old = existsSync(flags.baseline) ? readJson<Record<string, Outcome>>(flags.baseline) : {};
		writeFileSync(flags.baseline, `${JSON.stringify({ ...old, ...fresh }, null, "\t")}\n`);
		console.log(`baseline written: ${flags.baseline}`);
		return 0;
	}
	if (!existsSync(flags.baseline)) {
		console.error(`no baseline at ${flags.baseline}; run with --update-baseline`);
		return 1;
	}
	const changed = diffBaseline(results, readJson<Record<string, Outcome>>(flags.baseline));
	console.log(changed.length ? `baseline differs: ${changed.join(", ")}` : "baseline matches");
	return changed.length ? 1 : 0;
}

main().then(
	(code) => void (process.exitCode = code),
	(err: unknown) => {
		console.error(err);
		process.exitCode = 2;
	}
);
