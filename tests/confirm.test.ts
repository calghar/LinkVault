import { beforeEach, describe, expect, it } from "vitest";
import { createFakeApp, loadFixtureVault } from "./fake-app";
import { noticeLog, resetNotices } from "./obsidian.stub";
import { scriptLLM } from "./scripted-llm";
import {
	applyConfirmation,
	type ConfirmRequest,
	type Confirmation,
	type Confirmer,
	type ReviewProposal,
} from "../src/confirm-modal";
import { processInboxNote, processLink } from "../src/processor";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";
import { getKBFiles } from "../src/vault";
import type { TFile } from "obsidian";

const FIXTURES = loadFixtureVault();
const ARXIV = "Inbox/01-arxiv-paper.md";
const GITHUB = "Inbox/02-github-repo.md";
const AI_SECURITY = "Knowledge Base/AI-Security.md";

const ARXIV_REPLIES = [
	JSON.stringify({
		title: "Indirect Prompt Injection Attacks",
		keypoints: "Benchmark of injection attacks on tool-using agents",
		kind: "paper",
		domain: "ai security",
	}),
	"MATCH: AI-Security",
	"MATCH: AI Red-Teaming & Evaluation",
];
const GITHUB_REPLIES = [
	JSON.stringify({
		title: "cluster-audit-lite",
		keypoints: "Go RBAC and pod-security auditor",
		kind: "tool",
		domain: "kubernetes",
	}),
	"NEW: Kubernetes-Auditing",
	JSON.stringify({
		name: "Kubernetes-Security-Tools",
		tags: ["kubernetes"],
		description: "Tools for auditing Kubernetes clusters.",
		section: "Audit Tools",
	}),
];

function setup(
	active: string,
	replies: string[],
	overrides: Partial<LinkVaultSettings>
) {
	const app = createFakeApp(FIXTURES);
	app.setActive(active);
	const llm = scriptLLM(replies);
	const settings = {
		...DEFAULT_SETTINGS,
		provider: "ollama" as const,
		afterProcessing: "trash" as const,
		...overrides,
	};
	return { app, llm, settings };
}

// eslint-disable-next-line no-unused-vars -- type-position parameter name
function recorder(answer: (request: ConfirmRequest) => Confirmation) {
	const requests: ConfirmRequest[] = [];
	const confirm: Confirmer = (request) => {
		requests.push(request);
		return Promise.resolve(answer(request));
	};
	return { requests, confirm };
}

const cancel: Confirmation = { kind: "cancel" };

beforeEach(resetNotices);

describe("applyConfirmation", () => {
	const app = createFakeApp(FIXTURES);
	const kbFiles: TFile[] = getKBFiles(app, DEFAULT_SETTINGS);
	const review: ReviewProposal = {
		section: "Notable Papers",
		title: "t",
		keypoints: "k",
		newNoteSections: ["Audit Tools"],
		sections: { "AI-Security": ["Notable Papers", "Related"] },
	};

	it("accept", () => {
		expect(applyConfirmation({ kind: "new", name: "Kubernetes-Tools" }, kbFiles)).toEqual({
			kind: "create",
			name: "Kubernetes-Tools",
			edits: undefined,
		});
	});

	it("edited-name-validated", () => {
		const result = applyConfirmation({ kind: "new", name: "a/b" }, kbFiles);
		expect(result.kind).toBe("invalid");
	});

	it("invalid-stays-open", () => {
		for (const name of ["", "   ", "../escape"]) {
			expect(applyConfirmation({ kind: "new", name }, kbFiles).kind).toBe("invalid");
		}
	});

	it("pick-existing", () => {
		const result = applyConfirmation({ kind: "existing", basename: "AI-Security" }, kbFiles);
		expect(result).toMatchObject({ kind: "existing", file: { basename: "AI-Security" } });
	});

	it("a typed name that matches an existing note files into it", () => {
		const result = applyConfirmation({ kind: "new", name: "AI-Security" }, kbFiles);
		expect(result.kind).toBe("existing");
	});

	it("cancel", () => {
		expect(applyConfirmation({ kind: "cancel" }, kbFiles)).toEqual({ kind: "cancel" });
	});

	it("edit-section accepts only a section of the chosen note", () => {
		const ok = applyConfirmation(
			{
				kind: "existing",
				basename: "AI-Security",
				edits: { section: "Related", title: "t", keypoints: "k" },
			},
			kbFiles,
			review
		);
		expect(ok).toMatchObject({ kind: "existing", edits: { section: "Related" } });

		const bad = applyConfirmation(
			{
				kind: "existing",
				basename: "AI-Security",
				edits: { section: "Audit Tools", title: "t", keypoints: "k" },
			},
			kbFiles,
			review
		);
		expect(bad.kind).toBe("invalid");
	});

	it("edit-keypoints-sanitised", () => {
		const result = applyConfirmation(
			{
				kind: "existing",
				basename: "AI-Security",
				edits: { section: "Related", title: " A\n title ", keypoints: "line one\n\n  line two" },
			},
			kbFiles,
			review
		);
		expect(result).toMatchObject({
			edits: { title: "A title", keypoints: "line one line two" },
		});
	});

	it("an empty title is invalid", () => {
		const result = applyConfirmation(
			{
				kind: "existing",
				basename: "AI-Security",
				edits: { section: "Related", title: " \n ", keypoints: "k" },
			},
			kbFiles,
			review
		);
		expect(result.kind).toBe("invalid");
	});
});

describe("new-notes mode", () => {
	it("asks before creating and uses the confirmed name", async () => {
		const { app, settings } = setup(GITHUB, GITHUB_REPLIES, { confirmFiling: "new-notes" });
		const { requests, confirm } = recorder((r) => ({
			kind: "create",
			name: `${r.name}-Reviewed`,
		}));
		await processLink(app, settings, undefined, confirm);

		expect(requests).toHaveLength(1);
		expect(requests[0]).toMatchObject({ creating: true, name: "Kubernetes-Security-Tools" });
		expect(requests[0].review).toBeUndefined();
		expect(app.listFiles()).toContain("Knowledge Base/Kubernetes-Security-Tools-Reviewed.md");
		expect(app.listFiles()).not.toContain("Knowledge Base/Kubernetes-Security-Tools.md");
		expect(app.trashed).toEqual([GITHUB]);
	});

	it("an existing note picked in the dialog gets the row, matched by section", async () => {
		const { app, settings } = setup(
			GITHUB,
			[...GITHUB_REPLIES, "MATCH: Clusters & Containers"],
			{ confirmFiling: "new-notes" }
		);
		const { confirm } = recorder(() => ({
			kind: "existing",
			file: getKBFiles(app, settings).find((f) => f.basename === "Cloud-Security") as TFile,
		}));
		await processLink(app, settings, undefined, confirm);

		expect(app.readFile("Knowledge Base/Cloud-Security.md")).toContain("| cluster-audit-lite |");
		expect(app.listFiles()).toEqual(Object.keys(FIXTURES).filter((p) => p !== GITHUB).sort());
	});

	it("does not ask when the note already exists", async () => {
		const { app, settings } = setup(ARXIV, ARXIV_REPLIES, { confirmFiling: "new-notes" });
		const { requests, confirm } = recorder(() => cancel);
		await processLink(app, settings, undefined, confirm);
		expect(requests).toEqual([]);
		expect(app.trashed).toEqual([ARXIV]);
	});

	it("defers without a confirmer and writes nothing", async () => {
		const { app, llm, settings } = setup(GITHUB, GITHUB_REPLIES, { confirmFiling: "new-notes" });
		const file = app.vault.getAbstractFileByPath(GITHUB) as TFile;
		const outcome = await processInboxNote(app, settings, file);

		expect(outcome).toEqual({ kind: "needs-confirm" });
		expect(llm.requests).toHaveLength(3);
		expect(app.listFiles()).toEqual(Object.keys(FIXTURES).sort());
		expect(app.trashed).toEqual([]);
	});

	it("off never asks", async () => {
		const { app, settings } = setup(GITHUB, GITHUB_REPLIES, {});
		const { requests, confirm } = recorder(() => cancel);
		await processLink(app, settings, undefined, confirm);
		expect(requests).toEqual([]);
		expect(app.listFiles()).toContain("Knowledge Base/Kubernetes-Security-Tools.md");
	});

	it("cancel leaves the note in the inbox", async () => {
		const { app, settings } = setup(GITHUB, GITHUB_REPLIES, { confirmFiling: "new-notes" });
		const { confirm } = recorder(() => cancel);
		await processLink(app, settings, undefined, confirm);

		expect(app.listFiles()).toEqual(Object.keys(FIXTURES).sort());
		expect(app.trashed).toEqual([]);
		expect(noticeLog).toEqual(["LinkVault: left in Inbox — cancelled."]);
	});
});

describe("all mode", () => {
	it("shows the proposal and files where the user chose", async () => {
		const { app, llm, settings } = setup(ARXIV, ARXIV_REPLIES, { confirmFiling: "all" });
		const { requests, confirm } = recorder((r) => ({
			kind: "existing",
			file: getKBFiles(app, settings).find((f) => f.basename === "AI-Security") as TFile,
			edits: {
				section: "Notable Papers",
				title: r.review?.title ?? "",
				keypoints: "edited key points",
			},
		}));
		await processLink(app, settings, undefined, confirm);

		expect(requests).toHaveLength(1);
		expect(requests[0].creating).toBe(false);
		expect(requests[0].review).toMatchObject({
			section: "AI Red-Teaming & Evaluation",
			title: "Indirect Prompt Injection Attacks",
		});
		expect(requests[0].review?.sections["AI-Security"]).toContain("Notable Papers");
		expect(llm.requests).toHaveLength(3);

		const text = app.readFile(AI_SECURITY);
		const notable = text.slice(text.indexOf("## Notable Papers"));
		expect(notable).toContain(
			"| Indirect Prompt Injection Attacks | [Link](https://arxiv.org/abs/2601.00001) | edited key points |"
		);
		expect(text.slice(0, text.indexOf("## Notable Papers"))).not.toContain("edited key points");
	});

	it("cancel-before-write leaves the KB and the inbox note untouched", async () => {
		const { app, settings } = setup(ARXIV, ARXIV_REPLIES, { confirmFiling: "all" });
		const { confirm } = recorder(() => cancel);
		await processLink(app, settings, undefined, confirm);

		expect(app.readFile(AI_SECURITY)).toBe(FIXTURES[AI_SECURITY]);
		expect(app.trashed).toEqual([]);
		expect(noticeLog).toEqual(["LinkVault: left in Inbox — cancelled."]);
	});

	it("a new note is proposed with its own section and created only after confirm", async () => {
		const { app, settings } = setup(GITHUB, GITHUB_REPLIES, { confirmFiling: "all" });
		const { requests, confirm } = recorder((r) => ({
			kind: "create",
			name: r.name,
			edits: { section: "Audit Tools", title: "Renamed", keypoints: "kp" },
		}));
		await processLink(app, settings, undefined, confirm);

		expect(requests[0]).toMatchObject({ creating: true });
		expect(requests[0].review?.newNoteSections).toEqual(["Audit Tools"]);
		expect(app.readFile("Knowledge Base/Kubernetes-Security-Tools.md")).toContain(
			"| Renamed | [Link](https://github.com/example-org/cluster-audit-lite) | kp |"
		);
	});

	it("a batch run defers", async () => {
		const { app, settings } = setup(ARXIV, ARXIV_REPLIES, { confirmFiling: "all" });
		const file = app.vault.getAbstractFileByPath(ARXIV) as TFile;
		expect(await processInboxNote(app, settings, file)).toEqual({ kind: "needs-confirm" });
		expect(app.readFile(AI_SECURITY)).toBe(FIXTURES[AI_SECURITY]);
	});
});
