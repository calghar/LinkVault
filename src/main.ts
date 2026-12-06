import { Notice, Plugin } from "obsidian";
import {
	LinkVaultSettings,
	DEFAULT_SETTINGS,
	LinkVaultSettingTab,
} from "./settings";
import { confirmWithModal } from "./confirm-modal";
import { logError } from "./log";
import { processInboxNote, processLink } from "./processor";
import {
	noticeProgress,
	refuseDuringBatch,
	runBatch,
	showSummary,
} from "./batch";
import { undoRun, type FilingRecord } from "./undo";
import { rebuildKBIndex } from "./vault";
import { readApiKey, writeApiKey } from "./secrets";
import { migratePrompts } from "./prompt-migration";
import { markActiveRead, openRandomUnread } from "./link-notes/status";
import { buildLinkDigest } from "./link-notes/digest";
import { StoryPickerModal, keepDigestStory, keepableStories } from "./digest-keep";
import type { DigestStory } from "./digest-story";

// Obsidian ignores a command's returned promise, so a rejection would go unhandled.
function runCommand(fn: () => Promise<void>): () => Promise<void> {
	return async () => {
		try {
			await fn();
		} catch (err) {
			logError("Command failed:", err);
			new Notice(
				`LinkVault: ${err instanceof Error ? err.message : String(err)}`
			);
		}
	};
}

export default class LinkVaultPlugin extends Plugin {
	settings: LinkVaultSettings = DEFAULT_SETTINGS;
	// Filings of the latest run since load; memory only, so settings stay untouched.
	lastRun: FilingRecord[] = [];

	// Keeps the filings of a run that filed something, even one that failed part-way.
	private async recordRun(
		run: (onFiled: (record: FilingRecord) => void) => Promise<void>
	): Promise<void> {
		const records: FilingRecord[] = [];
		try {
			await run((record) => void records.push(record));
		} finally {
			if (records.length > 0) this.lastRun = records;
		}
	}

	// Runs after the picker closes, outside the command callback, so it is wrapped the same way.
	private keepStory(story: DigestStory): () => Promise<void> {
		return runCommand(async () => {
			// A batch may have started while the picker was open.
			if (refuseDuringBatch()) return;
			await this.recordRun((onFiled) =>
				keepDigestStory(this.app, this.settings, story, onFiled, confirmWithModal(this.app))
			);
		});
	}

	async onload(): Promise<void> {
		await this.loadSettings();

		this.addCommand({
			id: "process-link-to-kb",
			name: "Process link to KB",
			callback: runCommand(async () => {
				if (refuseDuringBatch()) return;
				await this.recordRun((onFiled) =>
					processLink(this.app, this.settings, onFiled, confirmWithModal(this.app))
				);
			}),
		});

		this.addCommand({
			id: "rebuild-kb-index",
			name: "Rebuild KB index",
			callback: runCommand(() => rebuildKBIndex(this.app, this.settings)),
		});

		this.addCommand({
			id: "process-inbox",
			name: "Process all inbox notes",
			callback: runCommand(async () => {
				await this.recordRun(async (onFiled) => {
					const summary = await runBatch(this.app, this.settings, {
						processNote: (file) =>
							processInboxNote(this.app, this.settings, file, onFiled),
						progress: noticeProgress(),
					});
					if (summary) showSummary(this.app, summary);
					else new Notice("LinkVault: stopping after the current note.");
				});
			}),
		});

		this.addCommand({
			id: "undo-last-filing",
			name: "Undo last filing",
			callback: runCommand(async () => {
				await undoRun(this.app, this.settings, this.lastRun);
				this.lastRun = [];
			}),
		});

		this.addCommand({
			id: "open-random-unread-link",
			name: "Open random unread link",
			callback: runCommand(() => openRandomUnread(this.app, this.settings)),
		});

		this.addCommand({
			id: "mark-link-read",
			name: "Mark link as read",
			callback: runCommand(() => markActiveRead(this.app, this.settings)),
		});

		this.addCommand({
			id: "build-link-digest",
			name: "Build link digest",
			callback: runCommand(() => buildLinkDigest(this.app, this.settings)),
		});

		this.addCommand({
			id: "keep-digest-story",
			name: "Keep digest story",
			callback: runCommand(async () => {
				if (refuseDuringBatch()) return;
				const stories = await keepableStories(this.app, this.settings);
				if (!stories) return;
				new StoryPickerModal(this.app, stories, (story) => void this.keepStory(story)()).open();
			}),
		});

		this.addSettingTab(new LinkVaultSettingTab(this.app, this));
	}

	async loadSettings(): Promise<void> {
		const raw =
			((await this.loadData()) as Record<string, unknown> | null) ?? {};
		await this.migrateApiKey(raw);
		this.settings = {
			...DEFAULT_SETTINGS,
			...(raw as Partial<LinkVaultSettings>),
		};
		if (migratePrompts(this.settings)) {
			await this.saveSettings();
		}
	}

	// One-time migration: move a legacy plaintext apiKey out of data.json into the
	// secret store. Writes to the store first and only scrubs the plaintext after the
	// write succeeds, so a store failure never loses the key (it retries next load).
	private async migrateApiKey(raw: Record<string, unknown>): Promise<void> {
		const legacy = raw.apiKey;
		if (typeof legacy !== "string" || legacy.length === 0) return;

		try {
			// Stored key wins: if one already exists, discard the plaintext without overwriting.
			if (readApiKey(this.app) === null) {
				writeApiKey(this.app, legacy);
			}
		} catch (err) {
			// Migration is best-effort: a secret-store failure must never abort onload,
			// or no commands get registered and the plugin silently does nothing.
			logError("API key migration failed:", err);
			return;
		}
		delete raw.apiKey;
		await this.saveData(raw);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}
