import { beforeEach, describe, expect, it } from "vitest";
import { createFakeApp, loadFixtureVault } from "./fake-app";
// By path: the real `obsidian` types have no Notice log.
import { noticeLog, resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import { processLink } from "../src/processor";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";
import { INDEX_BEGIN, INDEX_END } from "../src/vault";

const FIXTURES = loadFixtureVault();
const ARXIV = "Inbox/01-arxiv-paper.md";
const GITHUB = "Inbox/02-github-repo.md";
const AI_SECURITY = "Knowledge Base/AI-Security.md";
const INDEX = "Knowledge Base/Index.md";

const ARXIV_EXTRACT = JSON.stringify({
	title: "Indirect Prompt Injection Attacks",
	keypoints: "Benchmark of injection attacks on tool-using agents",
	kind: "paper",
	domain: "ai security",
});
const ARXIV_ROW =
	"| Indirect Prompt Injection Attacks | [Link](https://arxiv.org/abs/2601.00001) | Benchmark of injection attacks on tool-using agents |";
const FIRST_SECTION = "Prompt Injection & Adversarial Attacks";
const RED_TEAMING_TABLE =
	"## AI Red-Teaming & Evaluation\n\n| Title | Link | Key Points |\n|-------|------|-----------|\n";
const ARXIV_DONE = (section: string) =>
	`"Indirect Prompt Injection Attacks" -> AI-Security > ${section}`;

async function run(
	replies: string[],
	afterProcessing: LinkVaultSettings["afterProcessing"],
	active = ARXIV,
	extraFiles: Record<string, string> = {}
) {
	const app = createFakeApp({ ...FIXTURES, ...extraFiles });
	app.setActive(active);
	const llm = scriptLLM(replies);
	await processLink(app, { ...DEFAULT_SETTINGS, provider: "ollama", afterProcessing });
	const prompts = llm.bodies().map((b) => (JSON.parse(b) as { prompt: string }).prompt);
	return { app, llm, prompts };
}

beforeEach(resetNotices);

describe("processLink success paths", () => {
	it("existing-note match", async () => {
		const { app, llm, prompts } = await run(
			[ARXIV_EXTRACT, "MATCH: AI-Security", "MATCH: AI Red-Teaming & Evaluation"],
			"keep"
		);

		expect(llm.requests).toHaveLength(3);
		expect(prompts[0]).toContain("We study indirect prompt injection");
		expect(prompts[1]).toContain("Cloud-Security");
		expect(prompts[2]).toContain("Notable Papers");
		expect(prompts[2]).not.toContain("Cloud-Security");

		expect(app.readFile(AI_SECURITY)).toBe(
			FIXTURES[AI_SECURITY].replace(
				RED_TEAMING_TABLE,
				`${RED_TEAMING_TABLE}${ARXIV_ROW}\n`
			)
		);
		expect(app.listFiles()).toEqual(Object.keys(FIXTURES).sort());
		expect(noticeLog).toEqual([ARXIV_DONE("AI Red-Teaming & Evaluation")]);
		expect(app.trashed).toEqual([]);
	});

	it("NEW creates a note and rebuilds the index", async () => {
		const { app, llm, prompts } = await run(
			[
				JSON.stringify({
					title: "cluster-audit-lite",
					keypoints: "Go RBAC and pod-security auditor",
					kind: "tool",
					domain: "kubernetes",
				}),
				"NEW: Kubernetes-Auditing",
				JSON.stringify({
					name: "Kubernetes-Security-Tools",
					tags: ["kubernetes", "security audit"],
					description: "Tools for auditing Kubernetes clusters.",
					section: "Audit Tools",
				}),
			],
			"keep",
			GITHUB
		);

		// extract, file match, naming; the new note has one section, so no section call.
		expect(llm.requests).toHaveLength(3);
		expect(prompts[2]).toContain("Cloud-Security");
		expect(prompts[2]).toContain("Lightweight cluster RBAC");

		const created = "Knowledge Base/Kubernetes-Security-Tools.md";
		expect(app.readFile(created)).toBe(
			[
				"# Kubernetes Security Tools",
				"",
				"#kubernetes #security-audit",
				"",
				"[[Index]] → Tools for auditing Kubernetes clusters.",
				"",
				"---",
				"",
				"## Audit Tools",
				"",
				"| Title | Link | Key Points |",
				"|------|------|------|",
				"| cluster-audit-lite | [Link](https://github.com/example-org/cluster-audit-lite) | Go RBAC and pod-security auditor |",
				"",
			].join("\n")
		);

		const body = [
			"| Note | Sections | Links |",
			"| ---- | -------- | ----- |",
			"| [[AI-Security]] | Prompt Injection & Adversarial Attacks, AI Red-Teaming & Evaluation, LLM Security Defenses, Notable Papers, Related | 1 |",
			"| [[Cloud-Security]] | Clusters & Containers, Cloud IAM | 0 |",
			"| [[Kubernetes-Security-Tools]] | Audit Tools | 1 |",
			"| [[MCP-Security]] | Attack Research, Tools & Monitoring, Related | 0 |",
			"| [[Tools-Resources]] | Open-Source Tools, Talks & Videos, Blogs & Articles | 0 |",
		].join("\n");
		expect(app.readFile(INDEX)).toBe(
			`${FIXTURES[INDEX]}\n${INDEX_BEGIN}\n${body}\n${INDEX_END}\n`
		);

		for (const [path, text] of Object.entries(FIXTURES)) {
			if (path !== INDEX) expect(app.readFile(path)).toBe(text);
		}
		expect(noticeLog).toEqual([
			"Created new KB note: Kubernetes-Security-Tools",
			"LinkVault: index rebuilt (5 KB files).",
			'"cluster-audit-lite" -> Kubernetes-Security-Tools > Audit Tools',
		]);
		expect(app.trashed).toEqual([]);
	});

	it("URL already filed", async () => {
		const inbox = "Inbox/06-seen-before.md";
		const { app, llm } = await run(
			["{}", "MATCH: AI-Security"],
			"trash",
			inbox,
			{
				[inbox]:
					'---\ntitle: "Seen before"\nurl: https://example.com/injection-survey/\n---\n\nBody.\n',
			}
		);

		// extract and file match run first; the duplicate check stops before section/write.
		expect(llm.requests).toHaveLength(2);
		for (const [path, text] of Object.entries(FIXTURES)) {
			expect(app.readFile(path)).toBe(text);
		}
		expect(noticeLog).toEqual([
			"LinkVault: already filed in AI-Security — nothing written.",
		]);
		expect(app.trashed).toEqual([]);
		expect(app.readFile(inbox)).toContain("Seen before");
	});

	it("section reply NONE goes under first section with a notice", async () => {
		const { app, llm } = await run(
			[ARXIV_EXTRACT, "MATCH: AI-Security", "NONE"],
			"keep"
		);

		expect(llm.requests).toHaveLength(3);
		const firstTable =
			"| Title | Link | Key Points |\n|-------|------|-----------|\n";
		expect(app.readFile(AI_SECURITY)).toBe(
			FIXTURES[AI_SECURITY].replace(
				firstTable,
				`${firstTable}${ARXIV_ROW}\n`
			)
		);
		expect(noticeLog).toEqual([
			`LinkVault: no clear section in AI-Security — filed under "${FIRST_SECTION}".`,
			ARXIV_DONE(FIRST_SECTION),
		]);
		expect(app.trashed).toEqual([]);
	});

	it("afterProcessing trash trashes the inbox note", async () => {
		const { app, llm } = await run(
			[ARXIV_EXTRACT, "MATCH: AI-Security", "MATCH: AI Red-Teaming & Evaluation"],
			"trash"
		);

		expect(llm.requests).toHaveLength(3);
		expect(app.readFile(AI_SECURITY)).toContain(`${ARXIV_ROW}\n`);
		expect(app.trashed).toEqual([ARXIV]);
		expect(app.vault.getAbstractFileByPath(ARXIV)).toBeNull();
		expect(noticeLog).toEqual([ARXIV_DONE("AI Red-Teaming & Evaluation")]);
	});

	it("afterProcessing keep leaves it", async () => {
		const { app, llm } = await run(
			[ARXIV_EXTRACT, "MATCH: AI-Security", "MATCH: AI Red-Teaming & Evaluation"],
			"keep"
		);

		expect(llm.requests).toHaveLength(3);
		expect(app.readFile(AI_SECURITY)).toContain(`${ARXIV_ROW}\n`);
		expect(app.trashed).toEqual([]);
		expect(app.readFile(ARXIV)).toBe(FIXTURES[ARXIV]);
		expect(noticeLog).toEqual([ARXIV_DONE("AI Red-Teaming & Evaluation")]);
	});
});
