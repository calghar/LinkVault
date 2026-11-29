import { App, TFile, Notice, normalizePath } from "obsidian";
import type { LinkVaultSettings } from "./settings";
import { createRoutingProvider } from "./routing-model";
import {
	configuredContextWindow,
	createProvider,
	type AskOptions,
	type LLMProvider,
} from "./llm";
import {
	describeCandidate,
	getKBFiles,
	getSections,
	sanitizePromptText,
	truncate,
	truncateAtWord,
	resolveMatch,
	insertTableRow,
	buildNewKBFile,
	type NewNoteContext,
	trashFile,
	rebuildKBIndex,
	validateNewName,
	findDuplicate,
} from "./vault";
import { parseMatchReply } from "./match";
import { detectBadPage, usableClipperSummary, withClipperBlock } from "./capture";
import type { FilingRecord } from "./undo";
import { matchRule, parseRules, type RoutingRule } from "./rules";
import { confirmMode, decideFiling, type Confirmer } from "./confirm-modal";
import { REASON_BARE_NAME, REASON_SECTION_FALLBACK, recordReview, reviewSource } from "./review";
import { effectivePrompt, structuredOptions } from "./profile";
import { resolveKind } from "./url-kind";
import { createLinkNote } from "./link-notes/note";
import { resolveLinkNoteTags } from "./link-notes/tags";
import { findLinkNoteByUrl } from "./link-notes/dedupe";
import { inboxWhy, parseSummary } from "./link-notes/summary";
import { activeRowTemplate, renderRow, rowValues } from "./row-template";

const LOG_PREFIX = "[LinkVault]";
const RULE_SECTION_MISSING = "rule section missing";
const DONE_NOTICE_MS = 5000;
const DONE_NOTICE_DEBUG_MS = 10000;

export interface ExtractedMetadata {
	title: string;
	keypoints: string;
	kind: string;
	domain: string;
}

const CELL_TITLE_MAX = 60;
const CELL_KEYPOINTS_MAX = 80;
const AXIS_MAX_CHARS = 40;

// Summary, plus " [", both axes, ", " between them, "]".
const ROUTING_SUMMARY_MAX = CELL_KEYPOINTS_MAX + 2 * AXIS_MAX_CHARS + 5;

// No tokeniser ships with the plugin; four characters per token is the usual English ratio. Good
// enough to turn a silent truncation into a warning, not good enough to gate on.
const CHARS_PER_TOKEN = 4;

// Sections are named by artefact kind — "Key Blogs", "Notable Papers", "Tools & Monitoring" — an
// axis the summary alone does not carry. Measured: section accuracy 9/15 to 11/15.
export function routingSummary(metadata: ExtractedMetadata): string {
	const axes = [metadata.kind, metadata.domain].filter((v) => v.length > 0);
	const composed =
		axes.length > 0
			? `${metadata.keypoints} [${axes.join(", ")}]`
			: metadata.keypoints;
	// Sanitised here rather than at extraction: this is where model output re-enters a prompt.
	return sanitizePromptText(composed, ROUTING_SUMMARY_MAX);
}

function log(settings: LinkVaultSettings, ...args: unknown[]): void {
	if (settings.debugMode) {
		console.debug(LOG_PREFIX, ...args);
	}
}

export function renderPrompt(
	template: string,
	vars: Record<string, string>
): string {
	return template.replaceAll(/\{\{(\w+)\}\}/g, (match, key: string) =>
		Object.hasOwn(vars, key) ? vars[key] : match
	);
}

export function extractJSON(raw: string): Record<string, string> | null {
	const match = /\{[\s\S]*?\}/.exec(raw);
	if (!match) return null;
	try {
		const parsed: unknown = JSON.parse(match[0]);
		if (typeof parsed !== "object" || parsed === null) return null;
		return Object.fromEntries(
			Object.entries(parsed as Record<string, unknown>).map(
				([k, v]) => [k, typeof v === "string" ? v : String(v)]
			)
		);
	} catch {
		return null;
	}
}

async function extractMetadata(
	provider: LLMProvider,
	settings: LinkVaultSettings,
	content: string,
	fallbackTitle: string,
	url: string
): Promise<ExtractedMetadata> {
	try {
		const prompt = renderPrompt(effectivePrompt(settings, "extractPrompt"), {
			content,
		});
		const raw = await ask(
			provider,
			settings,
			prompt,
			"extract",
			structuredOptions(settings, "extractPrompt")
		);
		log(settings, "Extract raw response:", raw);

		const parsed = extractJSON(raw);
		// Only `small` cuts on a word; `standard` keeps the 1.2.0 cut so written rows stay identical.
		const cut = settings.modelProfile === "small" ? truncateAtWord : truncate;
		return {
			title: cut(parsed?.title ?? fallbackTitle, CELL_TITLE_MAX),
			keypoints: cut(parsed?.keypoints ?? "", CELL_KEYPOINTS_MAX),
			kind: resolveKind(
				settings.modelProfile,
				url,
				truncate(parsed?.kind ?? "", AXIS_MAX_CHARS),
				settings.detectUrlKinds === true
			),
			domain: truncate(parsed?.domain ?? "", AXIS_MAX_CHARS),
		};
	} catch (err) {
		console.error(LOG_PREFIX, "Extract failed:", err);
		new Notice("LinkVault: extract failed, using fallback title.");
		return { title: fallbackTitle, keypoints: "", kind: "", domain: "" };
	}
}

// One extra call, only for link notes; any failure leaves the row's key points as the summary.
async function summarizeLink(
	provider: LLMProvider,
	settings: LinkVaultSettings,
	metadata: ExtractedMetadata,
	content: string,
	why: string
): Promise<string> {
	try {
		const { title, keypoints } = metadata;
		const prompt = renderPrompt(settings.linkNoteSummaryPrompt, { title, keypoints, content, why });
		const raw = await ask(provider, settings, prompt, "summary");
		log(settings, "Summary raw response:", raw);
		return parseSummary(extractJSON(raw), keypoints);
	} catch (err) {
		console.error(LOG_PREFIX, "Summary failed:", err);
		return metadata.keypoints;
	}
}

// What the file-match call decided, before anything is written. Selecting an existing file and
// naming a new one are kept separate from acting on either, so the duplicate check can run in
// between — nothing is created until the link is known to be new.
type FileChoice =
	| { kind: "existing"; targetFile: TFile; bare: boolean }
	| { kind: "create"; proposedName: string | null }
	| { kind: "unnamed" };

// An oversized prompt is truncated by the provider without saying so. Every prompt is checked,
// not only the file match: the new-note prompt carries the whole truncated note and is the largest.
async function ask(
	provider: LLMProvider,
	settings: LinkVaultSettings,
	prompt: string,
	label: string,
	options?: AskOptions
): Promise<string> {
	const contextWindow = configuredContextWindow(settings);
	const estimate = Math.ceil(prompt.length / CHARS_PER_TOKEN);

	if (
		contextWindow !== null &&
		estimate + settings.maxTokens > contextWindow
	) {
		new Notice(
			`LinkVault: the ${label} prompt is about ${estimate} tokens and the context window is ${contextWindow}. Raise "Context window" in settings.`
		);
	}

	return provider.ask(prompt, options);
}

async function chooseKBFile(
	app: App,
	provider: LLMProvider,
	settings: LinkVaultSettings,
	metadata: ExtractedMetadata,
	kbFiles: TFile[]
): Promise<FileChoice> {
	// Two lists, deliberately different: the model reads names with their scope, its reply is
	// resolved against bare names only.
	const fileNames = kbFiles.map((f) => f.basename);
	const described = await Promise.all(
		kbFiles.map(async (f) =>
			describeCandidate(f.basename, await app.vault.cachedRead(f))
		)
	);
	log(settings, "Available KB files:", described);

	const prompt = renderPrompt(effectivePrompt(settings, "fileMatchPrompt"), {
		title: metadata.title,
		keypoints: routingSummary(metadata),
		fileList: described.join("\n"),
	});
	const raw = await ask(provider, settings, prompt, "file-match");
	log(settings, "File match raw response:", raw);

	const reply = parseMatchReply(raw, fileNames);

	if (reply.kind === "match") {
		const found = kbFiles.find((f) => f.basename === reply.name);
		if (found) return { kind: "existing", targetFile: found, bare: reply.bare };
	}

	// "No existing file fits" is the reason to create one, not a reason to stop. A name the
	// model volunteered is used as-is; otherwise one is derived from the note's content.
	if (reply.kind === "new") return { kind: "create", proposedName: reply.name };
	return { kind: "unnamed" };
}

interface DerivedNote {
	name: string;
	tags: string[];
	description: string;
	section: string;
}

// Describes a new KB note for the link: a broad subject name plus the tags and one-line
// description the note template needs. The existing note names go into the prompt so the model
// judges generality against them rather than naming the individual link.
//
// Returns null when the call fails or returns nothing usable — the caller then leaves the link
// unfiled rather than inventing a name of its own.
async function deriveNewNote(
	provider: LLMProvider,
	settings: LinkVaultSettings,
	metadata: ExtractedMetadata,
	content: string,
	existingBasenames: string[]
): Promise<DerivedNote | null> {
	try {
		const prompt = renderPrompt(effectivePrompt(settings, "newNotePrompt"), {
			title: metadata.title,
			keypoints: metadata.keypoints,
			content,
			fileList: existingBasenames.join("\n"),
		});
		const raw = await ask(
			provider,
			settings,
			prompt,
			"new-note",
			structuredOptions(settings, "newNotePrompt")
		);
		log(settings, "New note raw response:", raw);

		const parsed = extractJSON(raw);
		const name = parsed?.name?.trim();
		if (!name) return null;

		return {
			name,
			tags: parseTags(parsed?.tags),
			description: parsed?.description ?? "",
			section: parsed?.section ?? "",
		};
	} catch (err) {
		console.error(LOG_PREFIX, "Naming a new note failed:", err);
		return null;
	}
}

// extractJSON flattens every value to a string, so a tags array arrives as "a,b,c".
export function parseTags(value: string | undefined): string[] {
	if (!value) return [];
	return value
		.split(",")
		.map((tag) => tag.trim())
		.filter((tag) => tag.length > 0);
}

// Settles on the new note to create, or null when none can be had.
//
// The naming call is always made: it is the only step that sees the existing notes and is asked
// for a broad subject area, and it also supplies the tags and description the note template
// needs. A name volunteered during matching is used in its place only if the naming call fails,
// since that name describes the link rather than a subject area.
async function resolveNewNote(
	provider: LLMProvider,
	settings: LinkVaultSettings,
	metadata: ExtractedMetadata,
	content: string,
	proposedName: string | null,
	existingBasenames: string[]
): Promise<DerivedNote | null> {
	const derived = await deriveNewNote(
		provider, settings, metadata, content, existingBasenames
	);

	if (derived !== null) {
		const check = validateNewName(derived.name, existingBasenames);
		if (check.ok) return { ...derived, name: check.name };
		log(settings, "Derived name rejected:", derived.name, check.reason);
	}

	if (proposedName !== null) {
		const check = validateNewName(proposedName, existingBasenames);
		if (check.ok)
			return { name: check.name, tags: [], description: "", section: "" };
		log(settings, "Proposed name rejected:", proposedName, check.reason);
	}

	return null;
}

function newNoteContext(settings: LinkVaultSettings, note: DerivedNote): NewNoteContext {
	return {
		tags: note.tags,
		description: note.description,
		section: note.section,
		indexFile: settings.indexFile,
		headerMarker: settings.headerMarker,
	};
}

// Turns a described note into a target, reusing an existing note when the name collides.
async function createKBFile(
	app: App,
	settings: LinkVaultSettings,
	note: DerivedNote,
	kbFiles: TFile[]
): Promise<{ targetFile: TFile; createdNew: boolean }> {
	const existing = kbFiles.find((f) => f.basename === note.name);
	if (existing) return { targetFile: existing, createdNew: false };

	const filePath = normalizePath(`${settings.kbFolder}/${note.name}.md`);
	const targetFile = await app.vault.create(
		filePath,
		buildNewKBFile(note.name, newNoteContext(settings, note))
	);
	new Notice(`Created new KB note: ${note.name}`);
	return { targetFile, createdNew: true };
}

// Picks a section within an already-chosen file.
//
// Unlike the file choice, this falls back rather than declining: a link in the wrong section of
// the right note is visible and trivially moved, whereas an unfiled link is work. The fallback
// is announced so it is never silent.
async function matchSection(
	provider: LLMProvider,
	settings: LinkVaultSettings,
	metadata: ExtractedMetadata,
	targetFileName: string,
	targetContent: string
): Promise<{ section: string; fallback: boolean }> {
	const sections = getSections(targetContent);

	if (sections.length === 0) return { section: "Overview", fallback: false };

	// A one-section note is a silent catch-all: every link routed to it lands here whether or not
	// it fits. Logged rather than noticed — the signal that matters is the file choice.
	if (sections.length === 1) {
		log(
			settings,
			`Only one section in ${targetFileName} — filed under "${sections[0]}" without asking.`
		);
		return { section: sections[0], fallback: false };
	}

	let chosen: string | null = null;
	try {
		const prompt = renderPrompt(effectivePrompt(settings, "sectionMatchPrompt"), {
			title: metadata.title,
			keypoints: routingSummary(metadata),
			sectionList: sections.join("\n"),
			targetFile: targetFileName,
		});
		const raw = await ask(provider, settings, prompt, "section-match");
		log(settings, "Section match raw response:", raw);
		const reply = parseMatchReply(raw, sections);
		if (reply.kind === "match") chosen = resolveMatch(reply.name, sections);
	} catch (err) {
		console.error(LOG_PREFIX, "Section match failed:", err);
	}

	if (chosen) return { section: chosen, fallback: false };

	new Notice(
		`LinkVault: no clear section in ${targetFileName} — filed under "${sections[0]}".`
	);
	return { section: sections[0], fallback: true };
}

export async function processLink(
	app: App,
	settings: LinkVaultSettings,
	onFiled?: (record: FilingRecord) => void,
	confirm?: Confirmer
): Promise<void> {
	const file = app.workspace.getActiveFile();
	if (!file) {
		new Notice("No active file open.");
		return;
	}

	const inboxPath = settings.inboxFolder.toLowerCase();
	if (!file.path.toLowerCase().startsWith(inboxPath + "/")) {
		new Notice(
			`Active file is not in the "${settings.inboxFolder}" folder.`
		);
		return;
	}

	reportOutcome(settings, await processInboxNote(app, settings, file, onFiled, confirm));
}

export type Outcome =
	| { kind: "filed"; title: string; target: string; section: string; reviewReason?: string }
	| { kind: "duplicate"; existing: string }
	| { kind: "left-unnamed"; title: string }
	| { kind: "no-kb-files" }
	| { kind: "match-error"; message: string }
	| { kind: "left"; reason: string }
	| { kind: "needs-confirm" };

// Maps an outcome to the notice processLink has always shown for it.
function reportOutcome(settings: LinkVaultSettings, outcome: Outcome): void {
	switch (outcome.kind) {
		case "filed": {
			const msg = `"${outcome.title}" -> ${outcome.target} > ${outcome.section}`;
			new Notice(msg, settings.debugMode ? DONE_NOTICE_DEBUG_MS : DONE_NOTICE_MS);
			log(settings, "Done:", msg);
			return;
		}
		case "duplicate":
			new Notice(
				`LinkVault: already filed in ${outcome.existing} — nothing written.`
			);
			return;
		case "left-unnamed":
			new Notice(
				`LinkVault: could not name a note for "${outcome.title}" — left in ${settings.inboxFolder}.`
			);
			return;
		case "no-kb-files":
			new Notice(
				`LinkVault: no KB notes found in "${settings.kbFolder}".`
			);
			return;
		case "match-error":
			new Notice(`LinkVault: ${outcome.message}`);
			return;
		case "left":
			new Notice(
				`LinkVault: left in ${settings.inboxFolder} — ${outcome.reason}.`
			);
			return;
		case "needs-confirm":
			new Notice(
				`LinkVault: needs confirmation — left in ${settings.inboxFolder}.`
			);
			return;
	}
}

// A non-string stored value reads as no rules.
function ruleFor(settings: LinkVaultSettings, url: string): RoutingRule | null {
	const text = typeof settings.routingRules === "string" ? settings.routingRules : "";
	return matchRule(parseRules(text).rules, url);
}

// Core of processLink for one Inbox note: reports what happened, shows only progress notices.
export async function processInboxNote(
	app: App,
	settings: LinkVaultSettings,
	file: TFile,
	onFiled?: (record: FilingRecord) => void,
	confirm?: Confirmer
): Promise<Outcome> {
	// Read before filing: the note may be trashed by then.
	const source = reviewSource(app, file);
	const flags: string[] = [];
	const outcome = await fileInboxNote(app, settings, file, flags, onFiled, confirm);
	await recordReview(app, settings, outcome, source, flags);
	return outcome;
}

// `review` collects the reasons a filed link needs a second look.
async function fileInboxNote(
	app: App,
	settings: LinkVaultSettings,
	file: TFile,
	review: string[],
	onFiled?: (record: FilingRecord) => void,
	confirm?: Confirmer
): Promise<Outcome> {
	const noteContent = await app.vault.cachedRead(file);
	const cache = app.metadataCache.getFileCache(file);
	const fm = cache?.frontmatter;

	// Before any provider or LLM call: a wall page or an empty clip gets no model time.
	if (settings.detectBadPages === true) {
		const reason = detectBadPage(noteContent);
		if (reason) return { kind: "left", reason };
	}

	const url: string = typeof fm?.url === "string" ? fm.url : "";
	const fallbackTitle: string = typeof fm?.title === "string" ? fm.title : file.basename;
	const useClipper = settings.useClipperProperties === true;
	const truncatedContent = useClipper
		? withClipperBlock(fm, noteContent, settings.contentTruncateChars)
		: noteContent.slice(0, settings.contentTruncateChars);

	log(settings, "Processing file:", file.path);

	const provider = createProvider(app, settings);
	const routingProvider = createRoutingProvider(app, settings, provider);

	const clipped = useClipper ? usableClipperSummary(fm) : null;
	const metadata: ExtractedMetadata = clipped
		? {
				title: truncate(clipped.title, CELL_TITLE_MAX),
				keypoints: truncate(clipped.description, CELL_KEYPOINTS_MAX),
				kind: "",
				domain: "",
			}
		: await extractMetadata(
				provider, settings, truncatedContent, fallbackTitle, url
			);
	log(settings, "Extracted metadata:", metadata);

	const kbFiles = getKBFiles(app, settings);
	if (kbFiles.length === 0) return { kind: "no-kb-files" };

	const rule = ruleFor(settings, url);
	const ruleFile = rule && kbFiles.find((f) => resolveMatch(rule.note, [f.basename]));
	if (rule && !ruleFile) {
		return { kind: "left", reason: `rule target ${rule.note} not found` };
	}
	if (rule) log(settings, "Routing rule matched:", rule);

	let choice: FileChoice;
	try {
		choice = ruleFile
			? { kind: "existing", targetFile: ruleFile, bare: false }
			: await chooseKBFile(app, routingProvider, settings, metadata, kbFiles);
	} catch (err) {
		return {
			kind: "match-error",
			message: err instanceof Error ? err.message : String(err),
		};
	}

	// Before anything is created or written: a URL already in the KB needs no target at all,
	// and checking here means a duplicate never leaves an empty new note behind.
	if (url.length > 0) {
		const filedIn =
			findLinkNoteByUrl(app, settings, url) ??
			(await findDuplicate(app, settings, url))?.basename;
		if (filedIn) return { kind: "duplicate", existing: filedIn };
	}

	let candidate: TFile | null = null;
	let note: DerivedNote | null = null;

	if (choice.kind === "existing") {
		candidate = choice.targetFile;
	} else {
		// No existing note fits, so make one.
		note = await resolveNewNote(
			provider,
			settings,
			metadata,
			truncatedContent,
			choice.kind === "create" ? choice.proposedName : null,
			kbFiles.map((f) => f.basename)
		);

		// The one case that still leaves a link unfiled: no usable name could be produced.
		if (note === null) return { kind: "left-unnamed", title: metadata.title };

		const name = note.name;
		candidate = kbFiles.find((f) => f.basename === name) ?? null;
		if (candidate) note = null;
	}

	// A rule's section when it exists in the note, else the model's pick within the content.
	const proposeSection = async (name: string, content: string) => {
		const ruleSection = rule?.section ? resolveMatch(rule.section, getSections(content)) : null;
		const matched = ruleSection
			? { section: ruleSection, fallback: false }
			: await matchSection(routingProvider, settings, metadata, name, content);
		return {
			...matched,
			reviewReason: rule?.section && !ruleSection ? RULE_SECTION_MISSING : undefined,
		};
	};

	const mode = confirmMode(settings);
	const draft = note ? buildNewKBFile(note.name, newNoteContext(settings, note)) : null;
	const proposed =
		mode === "all"
			? await proposeSection(
					candidate?.basename ?? note?.name ?? "",
					candidate ? await app.vault.cachedRead(candidate) : (draft ?? "")
				)
			: null;
	const decision = await decideFiling(app, {
		mode,
		confirm,
		kbFiles,
		target: candidate,
		newName: note?.name ?? null,
		proposal: {
			section: proposed?.section ?? "",
			title: metadata.title,
			keypoints: metadata.keypoints,
			newNoteSections: draft ? getSections(draft) : [],
		},
	});
	if (decision.kind === "needs-confirm") return { kind: "needs-confirm" };
	if (decision.kind === "cancel") return { kind: "left", reason: "cancelled" };
	if (decision.file) {
		candidate = decision.file;
		note = null;
	} else if (note && decision.name) {
		note = { ...note, name: decision.name };
	}

	const resolved = note
		? await createKBFile(app, settings, note, kbFiles)
		: candidate && { targetFile: candidate, createdNew: false };
	if (!resolved) return { kind: "left-unnamed", title: metadata.title };
	const { targetFile, createdNew } = resolved;

	const targetFileName = targetFile.basename;
	log(settings, "Target KB note:", targetFileName, { createdNew });

	const edits = decision.edits;
	const { section: sectionName, reviewReason, fallback } = edits
		? { section: edits.section, reviewReason: undefined, fallback: false }
		: await proposeSection(targetFileName, await app.vault.cachedRead(targetFile));
	log(settings, "Matched section:", sectionName, reviewReason ?? "");
	if (choice.kind === "existing" && choice.bare && !decision.file) review.push(REASON_BARE_NAME);
	if (reviewReason) review.push(reviewReason);
	if (fallback) review.push(REASON_SECTION_FALLBACK);

	const title = edits ? truncate(edits.title, CELL_TITLE_MAX) : metadata.title;
	const keypoints = edits ? truncate(edits.keypoints, CELL_KEYPOINTS_MAX) : metadata.keypoints;
	const newRow = renderRow(
		activeRowTemplate(settings),
		rowValues(
			app,
			settings,
			{ title, url, keypoints, kind: metadata.kind, field: metadata.domain },
			targetFile
		)
	);
	// Computed from the text current at write time, so edits made during the LLM calls survive.
	const contentAfter = await app.vault.process(targetFile, (data) =>
		insertTableRow(data, sectionName, newRow, settings.headerMarker)
	);
	// Reported now so undo works if a later step throws; the link note fields and inboxTrashed are filled in below.
	const record: FilingRecord = {
		targetPath: targetFile.path,
		section: sectionName,
		row: newRow,
		createdNote: createdNew,
		contentAfter: createdNew ? contentAfter : undefined,
		inboxPath: file.path,
		inboxTrashed: false,
	};
	onFiled?.(record);

	// A new KB file changed the index's file set — refresh it. Best-effort: the row is
	// already saved, so a refresh failure is reported but never reverses the insert.
	if (createdNew) {
		try {
			await rebuildKBIndex(app, settings);
		} catch (err) {
			console.error(LOG_PREFIX, "Index refresh failed:", err);
			new Notice("LinkVault: link saved, but index refresh failed.");
		}
	}

	// Written last and best-effort: the row stays, and a failure keeps the Inbox note.
	let linkNoteFailed = false;
	if (settings.createLinkNotes) {
		const why = inboxWhy(fm);
		try {
			record.linkNotePath = await createLinkNote(app, settings, {
				url,
				title: metadata.title,
				summary: await summarizeLink(provider, settings, metadata, truncatedContent, why),
				why,
				kind: metadata.kind,
				field: metadata.domain,
				tags: await resolveLinkNoteTags(app, settings.linkNoteTags, targetFile, (tagList) =>
					ask(provider, settings, renderPrompt(settings.tagPrompt, {
						title: metadata.title, keypoints: metadata.keypoints, tagList,
					}), "tag")
				),
				kbNote: targetFileName,
			});
			const created = app.vault.getAbstractFileByPath(record.linkNotePath);
			if (created instanceof TFile) record.linkNoteMtime = created.stat.mtime;
		} catch (err) {
			linkNoteFailed = true;
			console.error(LOG_PREFIX, "Link note failed:", err);
			new Notice(
				`LinkVault: link saved, but no link note was created — kept ${file.basename} in ${settings.inboxFolder}.`
			);
		}
	}

	if (settings.afterProcessing === "trash" && !linkNoteFailed) {
		await trashFile(app, file);
		record.inboxTrashed = true;
	}

	return {
		kind: "filed",
		title,
		target: targetFileName,
		section: sectionName,
		...(reviewReason && { reviewReason }),
	};
}
