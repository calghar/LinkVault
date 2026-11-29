import type { ModelProfile } from "./settings";

// null keeps the model kind: no rule matched or the URL is unparseable. Host rules precede `.pdf`.
function kindFromUrl(url: string): string | null {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return null;
	}
	const host = parsed.hostname.toLowerCase().replace(/^(www|m)\./, "");
	const [first, second] = parsed.pathname.split("/").filter(Boolean);

	if (host === "arxiv.org" && (first === "abs" || first === "pdf")) return "paper";
	if (host === "github.com" && first && first !== "orgs" && second) return "repo";
	if (host === "youtube.com" && first === "watch") return "video";
	if (host === "youtu.be" && first) return "video";
	return parsed.pathname.toLowerCase().endsWith(".pdf") ? "pdf" : null;
}

// Overrides under `small` or when `detect` is on; otherwise the model kind keeps rows identical.
export function resolveKind(
	profile: ModelProfile,
	url: string,
	modelKind: string,
	detect = false
): string {
	if (profile !== "small" && !detect) return modelKind;
	return kindFromUrl(url) ?? modelKind;
}
