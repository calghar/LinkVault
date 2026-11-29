import { Modal, Setting, type App, type TFile } from "obsidian";
import type { LinkVaultSettings } from "./settings";
import { getSections, validateNewName } from "./vault";

export type ConfirmFilingMode = "off" | "new-notes" | "all";

// A stored value of the wrong type reads as off.
export function confirmMode(settings: LinkVaultSettings): ConfirmFilingMode {
	const mode: unknown = settings.confirmFiling;
	return mode === "new-notes" || mode === "all" ? mode : "off";
}

export interface ReviewEdits {
	section: string;
	title: string;
	keypoints: string;
}

// What `all` mode shows: the proposal plus the sections the user may switch to.
export interface ReviewProposal extends ReviewEdits {
	newNoteSections: string[];
	sections: Record<string, string[]>;
}

export interface ConfirmRequest {
	creating: boolean;
	// The new note's name when creating, else the target note's name.
	name: string;
	kbFiles: TFile[];
	review?: ReviewProposal;
}

// What the user entered, before validation.
export type ConfirmChoice =
	| { kind: "new"; name: string; edits?: ReviewEdits }
	| { kind: "existing"; basename: string; edits?: ReviewEdits }
	| { kind: "cancel" };

export type Confirmation =
	| { kind: "create"; name: string; edits?: ReviewEdits }
	| { kind: "existing"; file: TFile; edits?: ReviewEdits }
	| { kind: "cancel" };

export type Confirmer = (request: ConfirmRequest) => Promise<Confirmation>;

export function collapseWhitespace(value: string): string {
	return value.replace(/\s+/g, " ").trim();
}

function cleanEdits(
	edits: ReviewEdits,
	allowedSections: string[]
): ReviewEdits | { reason: string } {
	const title = collapseWhitespace(edits.title);
	if (title === "") return { reason: "The title is empty." };
	if (!allowedSections.includes(edits.section)) {
		return { reason: "Pick one of the note's sections." };
	}
	return { section: edits.section, title, keypoints: collapseWhitespace(edits.keypoints) };
}

// A typed name takes the same validation as a generated one, so the dialog cannot bypass it.
export function applyConfirmation(
	choice: ConfirmChoice,
	kbFiles: TFile[],
	review?: ReviewProposal
): Confirmation | { kind: "invalid"; reason: string } {
	if (choice.kind === "cancel") return choice;

	let target: { name: string; file: TFile | null };
	if (choice.kind === "existing") {
		const file = kbFiles.find((f) => f.basename === choice.basename);
		if (!file) return { kind: "invalid", reason: "That note no longer exists." };
		target = { name: file.basename, file };
	} else {
		const check = validateNewName(choice.name, kbFiles.map((f) => f.basename));
		if (!check.ok) return { kind: "invalid", reason: check.reason };
		target = { name: check.name, file: kbFiles.find((f) => f.basename === check.name) ?? null };
	}

	let edits: ReviewEdits | undefined;
	if (review && choice.edits) {
		const allowed = target.file ? review.sections[target.name] ?? [] : review.newNoteSections;
		const cleaned = cleanEdits(choice.edits, allowed);
		if ("reason" in cleaned) return { kind: "invalid", reason: cleaned.reason };
		edits = cleaned;
	}

	return target.file
		? { kind: "existing", file: target.file, edits }
		: { kind: "create", name: target.name, edits };
}

export type FilingDecision =
	| { kind: "proceed"; file: TFile | null; name: string | null; edits: ReviewEdits | null }
	| { kind: "needs-confirm" }
	| { kind: "cancel" };

export interface FilingContext {
	mode: ConfirmFilingMode;
	// Absent in a batch: a run that needs an answer defers instead of asking.
	confirm?: Confirmer;
	kbFiles: TFile[];
	// Null when a new note is to be created.
	target: TFile | null;
	newName: string | null;
	proposal: ReviewEdits & { newNoteSections: string[] };
}

async function sectionsByNote(app: App, files: TFile[]): Promise<Record<string, string[]>> {
	const entries = await Promise.all(
		files.map(async (f) => [f.basename, getSections(await app.vault.cachedRead(f))] as const)
	);
	return Object.fromEntries(entries);
}

// `new-notes` asks only before a note is created; `all` asks before every write.
export async function decideFiling(app: App, ctx: FilingContext): Promise<FilingDecision> {
	const creating = ctx.target === null;
	const unasked: FilingDecision = { kind: "proceed", file: null, name: null, edits: null };
	if (ctx.mode === "off" || (ctx.mode === "new-notes" && !creating)) return unasked;
	if (!ctx.confirm) return { kind: "needs-confirm" };

	const review: ReviewProposal | undefined =
		ctx.mode === "all"
			? {
					...ctx.proposal,
					sections: await sectionsByNote(app, ctx.target ? [ctx.target] : ctx.kbFiles),
				}
			: undefined;
	const result = await ctx.confirm({
		creating,
		name: ctx.target?.basename ?? ctx.newName ?? "",
		kbFiles: ctx.kbFiles,
		review,
	});

	const edits = result.kind === "cancel" ? null : (result.edits ?? null);
	switch (result.kind) {
		case "cancel":
			return result;
		case "existing":
			return { kind: "proceed", file: result.file, name: null, edits };
		case "create":
			return { kind: "proceed", file: null, name: result.name, edits };
	}
}

// Resolves on close as cancel, so a dismissed dialog never holds a run open.
export function confirmWithModal(app: App): Confirmer {
	return (request) =>
		new Promise((resolve) => {
			let settled = false;
			const { review } = request;

			// Declared here so it closes over `request` and `settled`.
			class ConfirmModal extends Modal {
				private name = request.name;
				private existing = "";
				private section = review?.section ?? "";
				private title = review?.title ?? "";
				private keypoints = review?.keypoints ?? "";

				private sectionChoices(): string[] {
					if (!review) return [];
					if (this.existing) return review.sections[this.existing] ?? [];
					return request.creating ? review.newNoteSections : (review.sections[request.name] ?? []);
				}

				onOpen(): void {
					this.titleEl.setText(request.creating ? "Create a new note?" : "Review before filing");
					const error = this.contentEl.createEl("p", { cls: "mod-warning" });
					let sectionSelect: HTMLSelectElement | null = null;

					const fillSections = (): void => {
						if (!sectionSelect) return;
						sectionSelect.empty();
						const choices = this.sectionChoices();
						if (!choices.includes(this.section)) this.section = choices[0] ?? "";
						for (const s of choices) sectionSelect.createEl("option", { text: s, value: s });
						sectionSelect.value = this.section;
					};

					if (request.creating) {
						new Setting(this.contentEl).setName("Note name").addText((text) =>
							text.setValue(this.name).onChange((value) => (this.name = value))
						);
						new Setting(this.contentEl).setName("Or file into").addDropdown((dropdown) => {
							dropdown.addOption("", "Create the new note");
							for (const file of request.kbFiles) dropdown.addOption(file.basename, file.basename);
							dropdown.onChange((value) => {
								this.existing = value;
								this.section = "";
								fillSections();
							});
						});
					}
					if (review) {
						new Setting(this.contentEl).setName("Section").addDropdown((dropdown) => {
							sectionSelect = dropdown.selectEl;
							dropdown.onChange((value) => (this.section = value));
						});
						fillSections();
						new Setting(this.contentEl).setName("Title").addText((text) =>
							text.setValue(this.title).onChange((value) => (this.title = value))
						);
						new Setting(this.contentEl).setName("Key points").addText((text) =>
							text.setValue(this.keypoints).onChange((value) => (this.keypoints = value))
						);
					}

					new Setting(this.contentEl)
						.addButton((button) =>
							button.setButtonText("Confirm").setCta().onClick(() => {
								const edits = review
									? { section: this.section, title: this.title, keypoints: this.keypoints }
									: undefined;
								const choice: ConfirmChoice =
									this.existing || !request.creating
										? { kind: "existing", basename: this.existing || request.name, edits }
										: { kind: "new", name: this.name, edits };
								const result = applyConfirmation(choice, request.kbFiles, review);
								if (result.kind === "invalid") error.setText(result.reason);
								else this.finish(result);
							})
						)
						.addButton((button) =>
							button.setButtonText("Cancel").onClick(() => this.finish({ kind: "cancel" }))
						);
				}

				private finish(result: Confirmation): void {
					settled = true;
					resolve(result);
					this.close();
				}

				onClose(): void {
					if (!settled) resolve({ kind: "cancel" });
					this.contentEl.empty();
				}
			}

			new ConfirmModal(app).open();
		});
}
