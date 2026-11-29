import { beforeEach, describe, expect, it } from "vitest";
import { createFakeApp, loadFixtureVault } from "./fake-app";
import { resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import { localDate } from "../src/link-notes/note";
import { processLink } from "../src/processor";
import {
	activeRowTemplate,
	renderRow,
	validateRowTemplate,
	type RowValues,
} from "../src/row-template";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";
import { countLinks, formatTableRow, rebuildKBIndex } from "../src/vault";

const HEADER = DEFAULT_SETTINGS.headerMarker;
const DATED = "| {{title}} | [Link]({{url}}) | {{keypoints}} ({{date}}) |";
const VALUES: RowValues = {
	title: "Title",
	url: "https://example.com/a",
	keypoints: "Key points",
	date: "2026-11-29",
	kind: "repo",
	field: "kubernetes",
	tags: "#k8s #security",
	note: "[[2026-11-29 Title]]",
};

describe("renderRow", () => {
	it("empty template equals formatTableRow", () => {
		const awkward = { ...VALUES, title: "A | B", url: "https://en.wikipedia.org/wiki/Rust_(language)", keypoints: "c\nd" };
		for (const template of ["", "  \n "]) {
			for (const values of [VALUES, awkward]) {
				expect(renderRow(template, values)).toBe(
					formatTableRow(values.title, values.url, values.keypoints)
				);
			}
		}
	});

	it("escapes pipes in values", () => {
		const row = renderRow(DATED, { ...VALUES, title: "A | B", keypoints: "x|y\nz", url: "https://e.com/?a=1|2)" });
		expect(row).toBe(
			String.raw`| A \| B | [Link](https://e.com/?a=1\|2%29) | x\|y z (2026-11-29) |`
		);
	});

	it("unknown var verbatim", () => {
		const row = renderRow("| {{title}} | [Link]({{url}}) | {{nope}} {{ title }} {{note}} |", VALUES);
		expect(row).toBe(
			"| Title | [Link](https://example.com/a) | {{nope}} {{ title }} [[2026-11-29 Title]] |"
		);
	});

	it("does not expand variables inside values", () => {
		expect(renderRow(DATED, { ...VALUES, title: "{{url}}" })).toContain("| {{url}} |");
	});

	it("fills every variable", () => {
		const template = "| {{title}} | [Link]({{url}}) | {{kind}} {{field}} {{tags}} {{date}} |";
		expect(renderRow(template, VALUES)).toBe(
			"| Title | [Link](https://example.com/a) | repo kubernetes #k8s #security 2026-11-29 |"
		);
	});
});

describe("validateRowTemplate", () => {
	it("accepts empty and a matching template", () => {
		expect(validateRowTemplate("", HEADER)).toBeNull();
		expect(validateRowTemplate(DATED, HEADER)).toBeNull();
		expect(validateRowTemplate(`${DATED}\n`, HEADER)).toBeNull();
	});

	it("rejects missing ({{url}})", () => {
		expect(validateRowTemplate("| {{title}} | {{url}} | {{keypoints}} |", HEADER)).toContain("({{url}})");
	});

	it("rejects cell-count mismatch", () => {
		expect(validateRowTemplate("| {{title}} | [Link]({{url}}) |", HEADER)).toBe(
			"Row template has 2 cells; the table header has 3."
		);
		expect(validateRowTemplate("| a | [Link]({{url}}) | b | c |", HEADER)).toContain("4 cells");
	});

	it("does not count an escaped pipe as a cell", () => {
		expect(validateRowTemplate(String.raw`| a \| b | [Link]({{url}}) | c |`, HEADER)).toBeNull();
	});

	it("rejects missing edge pipes and multi-line templates", () => {
		expect(validateRowTemplate("{{title}} | [Link]({{url}}) | {{keypoints}}", HEADER)).toContain('"|"');
		expect(validateRowTemplate(`${DATED}\n${DATED}`, HEADER)).toContain("single line");
	});
});

describe("activeRowTemplate", () => {
	it("uses a valid stored template and drops an invalid one", () => {
		const settings = { ...DEFAULT_SETTINGS, rowTemplate: DATED };
		expect(activeRowTemplate(settings)).toBe(DATED);
		expect(activeRowTemplate({ ...settings, headerMarker: "| A | B |" })).toBe("");
		expect(activeRowTemplate({ ...settings, rowTemplate: "| x | y | z |" })).toBe("");
	});
});

describe("processLink with a row template", () => {
	const FIXTURES = loadFixtureVault();
	const INBOX = "Inbox/02-github-repo.md";
	const TARGET = "Knowledge Base/Cloud-Security.md";
	const INDEX = "Knowledge Base/Index.md";
	const REPLIES = [
		JSON.stringify({ title: "cluster-audit-lite", keypoints: "Go RBAC auditor", kind: "tool", domain: "kubernetes" }),
		"MATCH: Cloud-Security",
		"MATCH: Clusters & Containers",
	];
	const URL = "https://github.com/example-org/cluster-audit-lite";

	async function run(overrides: Partial<LinkVaultSettings>) {
		const app = createFakeApp(FIXTURES);
		// The shared fake App has no createFolder; link notes need one.
		Object.assign(app.vault, { createFolder: () => Promise.resolve() });
		app.setActive(INBOX);
		scriptLLM(REPLIES);
		const settings = { ...DEFAULT_SETTINGS, provider: "ollama" as const, afterProcessing: "keep" as const, ...overrides };
		await processLink(app, settings);
		await rebuildKBIndex(app, settings);
		return app;
	}

	beforeEach(resetNotices);

	it("default run writes the 1.2.0 row", async () => {
		const app = await run({});
		expect(app.readFile(TARGET)).toContain(`\n| cluster-audit-lite | [Link](${URL}) | Go RBAC auditor |\n`);
	});

	it("a custom template row raises the index count by 1", async () => {
		const before = countLinks(FIXTURES[TARGET], HEADER);
		const app = await run({ rowTemplate: DATED });

		const row = `| cluster-audit-lite | [Link](${URL}) | Go RBAC auditor (${localDate(new Date())}) |`;
		expect(app.readFile(TARGET)).toContain(`\n${row}\n`);
		expect(countLinks(app.readFile(TARGET), HEADER)).toBe(before + 1);
		expect(app.readFile(INDEX)).toContain(`| [[Cloud-Security]] | Clusters & Containers, Cloud IAM | ${before + 1} |`);
	});

	it("{{note}} links the link note that is created, and is empty when link notes are off", async () => {
		const template = "| {{title}} | [Link]({{url}}) | {{note}} |";
		const on = await run({ rowTemplate: template, createLinkNotes: true });
		const created = on.listFiles().filter((p) => !(p in FIXTURES) && p.endsWith(".md"));
		expect(created).toHaveLength(1);
		const name = created[0].replace(/^Links\//, "").replace(/\.md$/, "");
		expect(on.readFile(TARGET)).toContain(`| [Link](${URL}) | [[${name}]] |`);

		const off = await run({ rowTemplate: template });
		expect(off.readFile(TARGET)).toContain(`| [Link](${URL}) |  |`);
	});
});
