import { Notice, TFile, type App } from "obsidian";
import type { LinkVaultSettings } from "../settings";
import { writeManagedRegion } from "../vault";
import { localDate } from "./note";
import { linkNoteCandidates } from "./related";

export const DIGEST_FILE = "LinkVault Digest.md";
export const DIGEST_WINDOW_DAYS = 7;
export const DIGEST_BEGIN = "<!-- BEGIN LinkVault digest (auto-generated — do not edit inside) -->";
export const DIGEST_END = "<!-- END LinkVault digest -->";
const EMPTY_DIGEST = `_No link notes saved in the last ${DIGEST_WINDOW_DAYS} days._`;
const NO_KB_NOTE = "No KB note";
const MS_PER_DAY = 86_400_000;

export interface DigestNote {
	path: string;
	// KB note basename, without brackets; empty when the note has none.
	kbNote: string;
	// YYYY-MM-DD.
	dateSaved: string;
}

const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

// `today` is YYYY-MM-DD. The window runs from today minus 7 days through today, both inclusive.
export function buildDigestBody(notes: DigestNote[], today: string): string {
	const first = isoDay(Date.parse(today) - DIGEST_WINDOW_DAYS * MS_PER_DAY);
	const recent = notes
		.filter((n) => n.dateSaved >= first && n.dateSaved <= today)
		.sort((a, b) => b.dateSaved.localeCompare(a.dateSaved) || a.path.localeCompare(b.path));
	if (recent.length === 0) return EMPTY_DIGEST;

	const groups = new Map<string, DigestNote[]>();
	for (const n of recent) {
		const heading = n.kbNote === "" ? NO_KB_NOTE : `[[${n.kbNote}]]`;
		groups.set(heading, [...(groups.get(heading) ?? []), n]);
	}
	return [...groups]
		.sort(([a], [b]) => Number(a === NO_KB_NOTE) - Number(b === NO_KB_NOTE) || a.localeCompare(b))
		.map(([heading, items]) =>
			[`### ${heading}`, ...items.map((n) => `- [[${n.path.split("/").pop()?.replace(/\.md$/, "")}]] (${n.dateSaved})`)].join("\n")
		)
		.join("\n\n");
}

// Thrown inside vault.process to abort the write when the markers are malformed.
const MALFORMED_MARKERS = new Error("malformed digest markers");

export async function buildLinkDigest(app: App, settings: LinkVaultSettings): Promise<void> {
	const body = buildDigestBody(linkNoteCandidates(app, settings), localDate(new Date()));
	const file = app.vault.getAbstractFileByPath(DIGEST_FILE);
	if (file instanceof TFile) {
		try {
			await app.vault.process(file, (existing) => {
				const { text, ok } = writeManagedRegion(existing, body, DIGEST_BEGIN, DIGEST_END);
				if (!ok) throw MALFORMED_MARKERS;
				return text;
			});
		} catch (err) {
			if (err !== MALFORMED_MARKERS) throw err;
			new Notice(`LinkVault: digest markers in ${DIGEST_FILE} are malformed — fix them and rebuild. No changes written.`);
			return;
		}
	} else {
		await app.vault.create(DIGEST_FILE, writeManagedRegion("", body, DIGEST_BEGIN, DIGEST_END).text);
	}
	new Notice(`LinkVault: digest written to ${DIGEST_FILE}.`);
}
