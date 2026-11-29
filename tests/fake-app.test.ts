import { describe, it, expect } from "vitest";
// "obsidian" gives tsc the real classes the App type uses; vitest aliases it to the stub.
import { TFile, TFolder } from "obsidian";
import { createFakeApp, loadFixtureVault } from "./fake-app";
import { scriptLLM } from "./scripted-llm";
import { getKBFiles } from "../src/vault";
import { createProvider } from "../src/llm";
import { DEFAULT_SETTINGS } from "../src/settings";

function fileAt(app: ReturnType<typeof createFakeApp>, path: string): TFile {
	const file = app.vault.getAbstractFileByPath(path);
	if (!(file instanceof TFile)) throw new Error(`not a file: ${path}`);
	return file;
}

describe("fake vault", () => {
	it("process applies fn to current text", async () => {
		const app = createFakeApp({ "a.md": "one" });
		const file = fileAt(app, "a.md");
		await app.vault.modify(file, "two");
		const result = await app.vault.process(file, (data) => `${data}+x`);
		expect(result).toBe("two+x");
		expect(app.readFile("a.md")).toBe("two+x");
	});

	it("process writes nothing when fn throws", async () => {
		const app = createFakeApp({ "a.md": "one" });
		await expect(
			app.vault.process(fileAt(app, "a.md"), () => {
				throw new Error("boom");
			})
		).rejects.toThrow("boom");
		expect(app.readFile("a.md")).toBe("one");
	});

	it("loader exposes folder tree", () => {
		const app = createFakeApp(loadFixtureVault());
		const kb = app.vault.getAbstractFileByPath("Knowledge Base");
		expect(kb).toBeInstanceOf(TFolder);
		expect((kb as TFolder).children).toHaveLength(5);
		expect(
			getKBFiles(app, DEFAULT_SETTINGS).map((f) => f.basename).sort()
		).toEqual(["AI-Security", "Cloud-Security", "MCP-Security", "Tools-Resources"]);
		expect(app.listFiles()).toHaveLength(10);
	});

	it("active file and frontmatter are readable", () => {
		const app = createFakeApp(loadFixtureVault());
		expect(app.workspace.getActiveFile()).toBeNull();
		app.setActive("Inbox/02-github-repo.md");
		const active = app.workspace.getActiveFile();
		expect(active?.basename).toBe("02-github-repo");
		const fm = app.metadataCache.getFileCache(active as TFile)?.frontmatter;
		expect(fm?.url).toBe("https://github.com/example-org/cluster-audit-lite");
		expect(fm?.title).toBe("example-org/cluster-audit-lite");
	});

	it("trashFile removes and records", async () => {
		const app = createFakeApp({ "Inbox/a.md": "x", "Inbox/b.md": "y" });
		await app.fileManager.trashFile(fileAt(app, "Inbox/a.md"));
		expect(app.trashed).toEqual(["Inbox/a.md"]);
		expect(app.listFiles()).toEqual(["Inbox/b.md"]);
		expect(app.vault.getAbstractFileByPath("Inbox/a.md")).toBeNull();
	});
});

describe("scripted LLM", () => {
	it("serves queued replies and records bodies", async () => {
		const llm = scriptLLM(["first"]);
		const provider = createProvider(createFakeApp({}), {
			...DEFAULT_SETTINGS,
			provider: "ollama",
		});
		await expect(provider.ask("hi")).resolves.toBe("first");
		expect(llm.requests).toHaveLength(1);
		expect((JSON.parse(llm.bodies()[0]) as { prompt: string }).prompt).toBe("hi");
	});
});
