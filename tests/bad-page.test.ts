import { beforeEach, describe, expect, it } from "vitest";
import type { TFile } from "obsidian";
import { createFakeApp, loadFixtureVault } from "./fake-app";
import { noticeLog, resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import {
	BAD_PAGE_MIN_WORDS,
	BAD_PAGE_PHRASE_MAX_WORDS,
	detectBadPage,
} from "../src/capture";
import { processInboxNote, processLink } from "../src/processor";
import { DEFAULT_SETTINGS } from "../src/settings";

const SETTINGS = { ...DEFAULT_SETTINGS, provider: "ollama" as const };
const WALL = "Just a moment...\n\nEnable JavaScript and cookies to continue.";
const THIN_PATH = "Inbox/05-thin-clip.md";
const THIN_NOTE = `---\ntitle: "Just a moment..."\nurl: https://example.com/protected-page\n---\n\n${WALL}\n`;
const words = (n: number, prefix = ""): string =>
	`${prefix} ${Array.from({ length: n }, (_, i) => `w${i}`).join(" ")}`.trim();

// Abridged inline copies of seed fixtures 01-05; the full files are checked in "fixtures-01-05".
const FIXTURES: Record<string, string> = {
	"01-arxiv-paper": `---
title: "Indirect Prompt Injection Attacks Against Tool-Using LLM Agents"
url: https://arxiv.org/abs/2601.00001
tags: [clippings]
---

# Indirect Prompt Injection Attacks Against Tool-Using LLM Agents

Authors: A. Example, B. Sample. Submitted 3 Jan 2026. Subjects: cs.CR, cs.AI

## Abstract

We study indirect prompt injection against LLM agents that call external tools. An attacker plants instructions in web pages, emails or documents that the agent later retrieves. We build a benchmark of 400 injection cases across 12 tool types and evaluate five open and closed models. Attack success reaches 61% on the weakest agent and 18% on the strongest. We propose a tool-output sanitiser that lowers success to 4% at a 3% loss in completed tasks, and release code and data.

## 1 Introduction

Agents that browse, read mail and run code treat retrieved text as trusted context. This paper measures how often that trust is abused and what defences hold up.
`,
	"02-github-repo": `---
title: "example-org/cluster-audit-lite"
url: https://github.com/example-org/cluster-audit-lite
tags: [clippings]
---

# example-org/cluster-audit-lite

Lightweight cluster RBAC and pod-security auditor written in Go. 1.2k stars, MIT licence.

## README

cluster-audit-lite scans a live cluster or a directory of manifests and reports risky RBAC bindings, privileged pods, hostPath mounts and missing network policies. It runs as a single static binary with no cluster-side install.

### Usage

Outputs SARIF, JSON or a table. Ships a GitHub Action for pull-request checks.
`,
	"03-blog-post": `---
title: "What We Learned Running MCP Servers in Production"
url: https://blog.example.com/mcp-servers-in-production
tags: [clippings]
---

# What We Learned Running MCP Servers in Production

Posted by the Example Platform team, 12 Nov 2026.

After six months of running thirty internal MCP servers, three problems caused most of our incidents. First, tool descriptions drifted from behaviour, so agents called tools with the wrong arguments. Second, servers held long-lived credentials that no one rotated. Third, there was no audit trail of which agent called which tool.

We also learned to rate-limit by agent, not by server, because a single looping agent took down a shared server twice. The post ends with a checklist for teams adopting MCP.
`,
	"04-youtube-page": `---
title: "Fuzzing Rust Parsers with cargo-fuzz - Conference Talk"
url: https://www.youtube.com/watch?v=dQw4w9WgXcQ
tags: [clippings]
---

# Fuzzing Rust Parsers with cargo-fuzz - Conference Talk

Example Conf 2026 · 41:07 · 18,204 views · Channel: Example Conf

Description: Walkthrough of setting up cargo-fuzz for a binary-format parser, writing structure-aware fuzz targets, and triaging crashes. Covers corpus minimisation, sanitizers and CI integration.

Chapters: 0:00 Intro · 3:10 Why fuzz Rust · 9:45 Structure-aware targets · 22:30 Triage · 33:00 CI setup

Comments: 214 · Sign in to like · Subscribe · Up next: Other fuzzing talks · Show more
`,
	"05-thin-clip": THIN_NOTE,
};

beforeEach(resetNotices);

describe("bad-page detection", () => {
	it("empty", () => {
		expect(detectBadPage("---\ntitle: x\n---\n\n")).toBe("empty page");
		expect(detectBadPage("")).toBe("empty page");
		expect(detectBadPage(words(BAD_PAGE_MIN_WORDS - 1))).toBe("empty page");
		expect(detectBadPage(words(BAD_PAGE_MIN_WORDS))).toBeNull();
	});

	it("cloudflare-phrase", () => {
		expect(detectBadPage(WALL)).toBe("blocked page: just a moment");
		expect(detectBadPage(words(60, "Access\nDenied"))).toBe("blocked page: access denied");
	});

	it("long-page-with-phrase-passes", () => {
		const phrase = "page not found";
		expect(detectBadPage(words(BAD_PAGE_PHRASE_MAX_WORDS - 4, phrase))).toBe(
			`blocked page: ${phrase}`
		);
		expect(detectBadPage(words(BAD_PAGE_PHRASE_MAX_WORDS - 3, phrase))).toBeNull();
	});

	it("fixtures-01-05", () => {
		const verdicts = Object.entries(FIXTURES).map(([name, text]) => [name, detectBadPage(text)]);

		expect(verdicts).toEqual([
			["01-arxiv-paper", null],
			["02-github-repo", null],
			["03-blog-post", null],
			["04-youtube-page", null],
			["05-thin-clip", "blocked page: just a moment"],
		]);

		const full = Object.entries(loadFixtureVault()).filter(([path]) => path.startsWith("Inbox/")).sort();
		expect(full.map(([, text]) => detectBadPage(text))).toEqual([null, null, null, null, "blocked page: just a moment"]);
	});
});

describe("bad pages in processInboxNote", () => {
	const run = async (settings: typeof SETTINGS, replies: string[]) => {
		const app = createFakeApp({ ...loadFixtureVault(), [THIN_PATH]: THIN_NOTE });
		const llm = scriptLLM(replies);
		const outcome = await processInboxNote(app, settings, app.vault.getAbstractFileByPath(THIN_PATH) as TFile);
		return { app, llm, outcome };
	};

	it("setting on leaves the note with no LLM call", async () => {
		const { app, llm, outcome } = await run({ ...SETTINGS, detectBadPages: true }, []);

		expect(outcome).toEqual({ kind: "left", reason: "blocked page: just a moment" });
		expect(llm.requests).toHaveLength(0);
		expect(app.trashed).toEqual([]);
		expect(app.readFile(THIN_PATH)).toBe(THIN_NOTE);
	});

	it("setting off still calls the model", async () => {
		const { llm, outcome } = await run(SETTINGS, ["{}"]);

		expect(llm.requests.length).toBeGreaterThan(0);
		expect(outcome.kind).not.toBe("left");
	});

	it("shows the reason in a notice", async () => {
		const app = createFakeApp({ ...loadFixtureVault(), [THIN_PATH]: THIN_NOTE });
		app.setActive(THIN_PATH);
		await processLink(app, { ...SETTINGS, detectBadPages: true });

		expect(noticeLog).toEqual(["LinkVault: left in Inbox — blocked page: just a moment."]);
	});
});
