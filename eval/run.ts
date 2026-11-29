import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { setTimeout } from "node:timers";
import { parseArgs } from "node:util";
import { createFakeApp, loadFixtureVault, type FakeApp } from "../tests/fake-app";
import { resetNotices, setRequestUrl, type RequestOptions, type RequestResponse } from "../tests/obsidian.stub";
import { scriptLLM } from "../tests/scripted-llm";
import { processLink } from "../src/processor";
import { writeApiKey } from "../src/secrets";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";
import {
	classify,
	compareResults,
	diffBaseline,
	formatOutcome,
	hashPrompt,
	percentile,
	staleReason,
	summarize,
	type CaseResult,
	type EvalCase,
	type Outcome,
	type StoredStep,
} from "./metrics";

const { values: flags, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		kb: { type: "string", default: "eval/kb" },
		cases: { type: "string", default: "eval/cases.jsonl" },
		model: { type: "string" },
		replies: { type: "string" },
		baseline: { type: "string", default: "eval/baseline.json" },
		"update-baseline": { type: "boolean", default: false },
		live: { type: "boolean", default: false },
		provider: { type: "string" },
		runs: { type: "string", default: "1" },
		record: { type: "boolean", default: false },
		"ollama-host": { type: "string", default: DEFAULT_SETTINGS.ollamaHost },
		compare: { type: "boolean", default: false },
	},
});
const KEY_ENV: Record<string, string> = {
	anthropic: "ANTHROPIC_API_KEY",
	openrouter: "OPENROUTER_API_KEY",
};
const model = flags.model ?? "granite4.1-3b";
const repliesDir = flags.replies ?? `eval/replies/${model.replace(/[:/]/g, "-")}`;
const KB_DIR = DEFAULT_SETTINGS.kbFolder;
const settings: LinkVaultSettings = {
	...DEFAULT_SETTINGS,
	provider: flags.live ? (flags.provider as LinkVaultSettings["provider"]) : "ollama",
	model,
	ollamaHost: flags["ollama-host"],
	afterProcessing: "keep",
};

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;

// One provider request; `reply` stays null when the response was not a 200 with a reply.
interface Call {
	prompt: string;
	reply: string | null;
	ms: number;
}
let calls: Call[] = [];

interface WireJson {
	response?: string;
	content?: { text?: string }[];
	choices?: { message?: { content?: string } }[];
}

// `fetch` stands in for Obsidian's `requestUrl` so the provider classes build the real requests.
async function liveRequest(options: RequestOptions): Promise<RequestResponse> {
	const sent = options.body
		? (JSON.parse(options.body) as { prompt?: string; messages?: { content: string }[] })
		: {};
	const call: Call = { prompt: sent.prompt ?? sent.messages?.[0]?.content ?? "", reply: null, ms: 0 };
	calls.push(call);
	const start = performance.now();
	try {
		const res = await globalThis.fetch(options.url, {
			method: options.method,
			headers: options.headers,
			body: options.body,
		});
		const text = await res.text();
		let json: WireJson | undefined;
		try {
			json = JSON.parse(text) as WireJson;
		} catch {
			json = undefined;
		}
		if (res.status === 200) {
			call.reply = json?.response ?? json?.content?.[0]?.text ?? json?.choices?.[0]?.message?.content ?? null;
		}
		return { status: res.status, text, json };
	} catch (err) {
		// withRetry classifies transport errors by message.
		throw new Error(`Failed to fetch: ${String(err instanceof Error ? (err.cause ?? err) : err)}`);
	} finally {
		call.ms = performance.now() - start;
	}
}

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

async function runCase(
	c: EvalCase,
	kb: Record<string, string>,
	apiKey: string | undefined
): Promise<{ result: CaseResult; calls: Call[] }> {
	const stored = `${repliesDir}/${c.id}.json`;
	const steps = !flags.live && existsSync(stored)
		? readJson<{ steps: StoredStep[] }>(stored).steps
		: undefined;
	const inbox = `${settings.inboxFolder}/${c.id}.md`;
	const app = createFakeApp({
		...kb,
		[inbox]: `---\ntitle: "${c.title}"\nurl: ${c.url}\n---\n\n${c.content}\n`,
	});
	app.setActive(inbox);
	if (apiKey) writeApiKey(app, apiKey);
	const llm = flags.live ? undefined : scriptLLM((steps ?? []).map((s) => s.reply));
	calls = [];
	resetNotices();
	await processLink(app, settings);
	const answered = calls.filter((call) => call.reply !== null);
	const prompts = llm
		? llm.bodies().map((b) => (JSON.parse(b) as { prompt: string }).prompt)
		: answered.map((call) => call.prompt);
	return {
		result: {
			case: c,
			outcome: locate(app, c.url),
			prompts,
			replies: llm ? (steps ?? []).map((s) => s.reply) : answered.map((call) => call.reply ?? ""),
			stale: llm ? staleReason(prompts, steps) : null,
		},
		calls,
	};
}

// Live: the provider, key and run count must be valid before any request is sent.
function liveSetupError(): string | null {
	if (!flags.provider || !["anthropic", "ollama", "openrouter"].includes(flags.provider)) {
		return "--live needs --provider anthropic|ollama|openrouter";
	}
	if (!flags.model) return "--live needs --model";
	if (!(Number.parseInt(flags.runs, 10) >= 1)) return "--runs must be a positive integer";
	const env = KEY_ENV[flags.provider];
	return env && !process.env[env] ? `${flags.provider} needs ${env} in the environment` : null;
}

async function main(): Promise<number> {
	if (flags.compare) {
		const [a, b] = positionals;
		if (!b) {
			console.error("usage: --compare <a.json> <b.json>");
			return 2;
		}
		const load = (path: string) => readJson<{ cases: Record<string, { outcome: Outcome }> }>(path).cases;
		const diffs = compareResults(load(a), load(b));
		for (const d of diffs) console.log(`${d.id}\t${a}: ${d.a}\t${b}: ${d.b}`);
		return diffs.length ? 1 : 0;
	}
	if (flags.live) {
		const problem = liveSetupError();
		if (problem) {
			console.error(problem);
			return 2;
		}
		Object.assign(globalThis, { activeWindow: { setTimeout } });
		setRequestUrl(liveRequest);
	}
	const apiKey = flags.live ? process.env[KEY_ENV[flags.provider ?? ""] ?? ""] : undefined;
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

	let results: CaseResult[] = [];
	let lastCalls: Record<string, Call[]> = {};
	const latencies: number[] = [];
	for (let run = 0; run < (flags.live ? Number.parseInt(flags.runs, 10) : 1); run++) {
		results = [];
		lastCalls = {};
		for (const c of cases) {
			const ran = await runCase(c, kb, apiKey);
			results.push(ran.result);
			lastCalls[c.id] = ran.calls;
			latencies.push(...ran.calls.map((call) => call.ms));
		}
	}

	for (const r of results) {
		console.log(`${r.stale ? "STALE" : classify(r.case, r.outcome, kbNotes)}\t${r.case.id}\t${r.stale ?? formatOutcome(r.outcome)}`);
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

	if (flags.live) {
		const p50 = percentile(latencies, 50);
		const p95 = percentile(latencies, 95);
		const failed = Object.values(lastCalls).flat().filter((call) => call.reply === null).length;
		console.log(`latency over ${latencies.length} requests: p50 ${p50.toFixed(0)} ms, p95 ${p95.toFixed(0)} ms (failed requests, last run: ${failed})`);
		if (flags.record) {
			mkdirSync(repliesDir, { recursive: true });
			for (const r of results) {
				const recorded = r.prompts.map((p, i) => ({ hash: hashPrompt(p), reply: r.replies[i] }));
				writeFileSync(`${repliesDir}/${r.case.id}.json`, `${JSON.stringify({ steps: recorded }, null, "\t")}\n`);
			}
			console.log(`replies recorded: ${repliesDir}`);
		}
		const file = `eval/results/${model.replace(/[:/]/g, "-")}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
		mkdirSync("eval/results", { recursive: true });
		const byCase = Object.fromEntries(
			results.map((r) => [
				r.case.id,
				{
					outcome: r.outcome,
					status: classify(r.case, r.outcome, kbNotes),
					latencyMs: lastCalls[r.case.id].map((call) => Math.round(call.ms)),
				},
			])
		);
		const summary = { ...s, requests: latencies.length, p50Ms: p50, p95Ms: p95 };
		writeFileSync(file, `${JSON.stringify({ provider: flags.provider, model, runs: flags.runs, summary, cases: byCase }, null, "\t")}\n`);
		console.log(`results written: ${file}`);
		return 0;
	}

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
