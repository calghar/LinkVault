import type { ModelProfile } from "./settings";

// null keeps the model kind: unknown host, unparseable URL, or a path that names no item.
function kindFromUrl(url: string): string | null {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return null;
	}
	const host = parsed.hostname.toLowerCase().replace(/^(www|m)\./, "");
	const [first, second] = parsed.pathname.split("/").filter(Boolean);

	if (host === "arxiv.org") return first === "abs" || first === "pdf" ? "paper" : null;
	if (host === "github.com") return first && first !== "orgs" && second ? "repo" : null;
	if (host === "youtube.com") return first === "watch" ? "video" : null;
	if (host === "youtu.be") return first ? "video" : null;
	return null;
}

// Only `small` overrides; `standard` keeps the model kind so written rows stay identical.
export function resolveKind(
	profile: ModelProfile,
	url: string,
	modelKind: string
): string {
	if (profile !== "small") return modelKind;
	return kindFromUrl(url) ?? modelKind;
}
