import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type LinkVaultPluginType from "../src/main";
import { noticeLog, resetNotices } from "./obsidian.stub";
import { createFakeApp } from "./fake-app";

// Plain functions, not vi.fn: a spy attaches a handler to the promise it returns, which would
// hide an unhandled rejection from the second test.
const impl = vi.hoisted(() => ({
	processLink: (): Promise<void> => Promise.resolve(),
	rebuildKBIndex: (): Promise<void> => Promise.resolve(),
}));

vi.mock("../src/processor", async (importOriginal) => ({
	...(await importOriginal<typeof import("../src/processor")>()),
	processLink: () => impl.processLink(),
}));
vi.mock("../src/vault", async (importOriginal) => ({
	...(await importOriginal<typeof import("../src/vault")>()),
	rebuildKBIndex: () => impl.rebuildKBIndex(),
}));

// Explicit .ts: a stale gitignored src/main.js would otherwise shadow main.ts under vitest.
const MAIN_MODULE = "../src/main.ts";
const { default: PluginClass } = (await import(
	/* @vite-ignore */ MAIN_MODULE
)) as { default: typeof LinkVaultPluginType };

interface StubCommand {
	id: string;
	name: string;
	callback?: () => unknown;
}

async function registeredCommands(): Promise<StubCommand[]> {
	const plugin = new PluginClass(createFakeApp({}), {} as never);
	await plugin.onload();
	return (plugin as unknown as { commands: StubCommand[] }).commands;
}

function command(commands: StubCommand[], id: string): () => unknown {
	const callback = commands.find((c) => c.id === id)?.callback;
	if (!callback) throw new Error(`command ${id} not registered`);
	return callback;
}

beforeEach(() => {
	resetNotices();
	impl.processLink = () => Promise.resolve();
	impl.rebuildKBIndex = () => Promise.resolve();
	vi.spyOn(globalThis.console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe("command error handling", () => {
	it("rejecting callback shows LinkVault Notice", async () => {
		impl.processLink = () => Promise.reject(new Error("boom"));
		// Typed as Error so the rejection passes the lint rule; at runtime it is a string.
		const nonError = "plain string" as unknown as Error;
		impl.rebuildKBIndex = () => Promise.reject(nonError);
		const commands = await registeredCommands();

		await command(commands, "process-link-to-kb")();
		await command(commands, "rebuild-kb-index")();

		expect(noticeLog).toEqual([
			"LinkVault: boom",
			"LinkVault: plain string",
		]);
		expect(globalThis.console.error).toHaveBeenCalledTimes(2);
	});

	it("no unhandled rejection", async () => {
		impl.processLink = () => Promise.reject(new Error("boom"));
		impl.rebuildKBIndex = () => Promise.reject(new Error("boom"));
		const commands = await registeredCommands();
		const unhandled: unknown[] = [];
		const onUnhandled = (reason: unknown): number => unhandled.push(reason);
		globalThis.process.on("unhandledRejection", onUnhandled);

		try {
			// Obsidian ignores the returned promise, so the test does too.
			void command(commands, "process-link-to-kb")();
			void command(commands, "rebuild-kb-index")();
			await sleep(10);
		} finally {
			globalThis.process.off("unhandledRejection", onUnhandled);
		}

		expect(unhandled).toEqual([]);
	});

	it("a successful command shows no Notice", async () => {
		const commands = await registeredCommands();

		await command(commands, "process-link-to-kb")();

		expect(noticeLog).toEqual([]);
		expect(globalThis.console.error).not.toHaveBeenCalled();
	});
});

describe("commands", () => {
	it("command ids unchanged", async () => {
		const commands = await registeredCommands();
		expect(commands.map(({ id, name }) => ({ id, name }))).toEqual([
			{ id: "process-link-to-kb", name: "Process link to KB" },
			{ id: "rebuild-kb-index", name: "Rebuild KB index" },
			{ id: "process-inbox", name: "Process all inbox notes" },
			{ id: "undo-last-filing", name: "Undo last filing" },
			{ id: "open-random-unread-link", name: "Open random unread link" },
			{ id: "mark-link-read", name: "Mark link as read" },
			{ id: "build-link-digest", name: "Build link digest" },
			{ id: "keep-digest-story", name: "Keep digest story" },
		]);
	});
});
