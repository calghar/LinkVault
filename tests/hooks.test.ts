import { execFileSync, spawnSync } from "node:child_process";
import { accessSync, constants, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPTS = ["install-hooks.sh", "pre-commit.sh"];
let repo: string;

const git = (...args: string[]): string => execFileSync("git", args, { cwd: repo, encoding: "utf8" });
const sh = (script: string) => spawnSync("sh", [join("scripts", script)], { cwd: repo, encoding: "utf8" });
const hookPath = (): string => join(repo, ".git", "hooks", "pre-commit");

beforeEach(() => {
	repo = realpathSync(mkdtempSync(join(tmpdir(), "linkvault-hooks-")));
	git("init", "-q");
	mkdirSync(join(repo, "scripts"));
	for (const name of SCRIPTS) copyFileSync(join("scripts", name), join(repo, "scripts", name));
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("install-hooks.sh", () => {
	it("leaves one executable symlink to pre-commit.sh after two runs", () => {
		expect(sh("install-hooks.sh").status).toBe(0);
		expect(sh("install-hooks.sh").status).toBe(0);

		expect(lstatSync(hookPath()).isSymbolicLink()).toBe(true);
		expect(readlinkSync(hookPath())).toBe(join(repo, "scripts", "pre-commit.sh"));
		expect(() => accessSync(hookPath(), constants.X_OK)).not.toThrow();
		expect(readdirSync(join(repo, ".git", "hooks")).filter((f) => f === "pre-commit")).toHaveLength(1);
	});

	it("refuses to overwrite an existing regular-file hook", () => {
		mkdirSync(join(repo, ".git", "hooks"), { recursive: true });
		writeFileSync(hookPath(), "#!/bin/sh\nexit 0\n", { mode: 0o755 });

		const result = sh("install-hooks.sh");

		expect(result.status).not.toBe(0);
		expect(lstatSync(hookPath()).isSymbolicLink()).toBe(false);
	});
});

describe("pre-commit.sh", () => {
	it("exits 0 without running lint when no ts, mjs or json file is staged", () => {
		writeFileSync(join(repo, "notes.md"), "# notes\n");
		git("add", "notes.md");

		const result = sh("pre-commit.sh");

		expect(result.status).toBe(0);
		expect(result.stdout).not.toContain("npm run lint");
	});

	it("names lint:fix in its failure message and package.json defines that script", () => {
		expect(readFileSync(join("scripts", "pre-commit.sh"), "utf8")).toContain("npm run lint:fix");
		const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
		expect(pkg.scripts["lint:fix"]).toContain("--fix");
	});
});
