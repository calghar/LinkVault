// Routing rules: one per line, `pattern -> Note` or `pattern -> Note > Section`.

export interface RoutingRule {
	host: string;
	wildcard: boolean;
	path: string;
	note: string;
	section: string | null;
}

export interface RuleError {
	line: number;
	text: string;
	reason: string;
}

export interface ParsedRules {
	rules: RoutingRule[];
	errors: RuleError[];
}

const ARROW = "->";
const SECTION_SEPARATOR = ">";
const COMMENT = /(^|\s)#.*$/;
// At least two host labels, so a bare TLD such as `*.com` is rejected.
const PATTERN = /^(\*\.)?((?:[a-z\d-]+\.)+[a-z\d-]+)(\/.*)?$/i;
const WWW_PREFIX = /^www\./;

function parseRule(text: string): RoutingRule | string {
	const arrow = text.indexOf(ARROW);
	if (arrow < 0) return `missing "${ARROW}"`;
	const pattern = PATTERN.exec(text.slice(0, arrow).trim());
	if (!pattern) return "invalid pattern";

	const target = text.slice(arrow + ARROW.length);
	const split = target.indexOf(SECTION_SEPARATOR);
	const note = (split < 0 ? target : target.slice(0, split)).trim();
	const section = split < 0 ? null : target.slice(split + 1).trim();
	if (note.length === 0) return "missing note";
	if (section === "") return "missing section";

	return {
		host: pattern[2].toLowerCase().replace(WWW_PREFIX, ""),
		wildcard: pattern[1] !== undefined,
		path: pattern[3] ?? "",
		note,
		section,
	};
}

// A failing line is reported with its 1-based number and left out of `rules`.
export function parseRules(text: string): ParsedRules {
	const rules: RoutingRule[] = [];
	const errors: RuleError[] = [];
	text.split(/\r?\n/).forEach((raw, index) => {
		const line = raw.replace(COMMENT, "").trim();
		if (line.length === 0) return;
		const parsed = parseRule(line);
		if (typeof parsed === "string") {
			errors.push({ line: index + 1, text: line, reason: parsed });
		} else {
			rules.push(parsed);
		}
	});
	return { rules, errors };
}

// First rule in text order whose host and path prefix fit the URL.
export function matchRule(rules: RoutingRule[], url: string): RoutingRule | null {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return null;
	}
	const host = parsed.hostname.toLowerCase();
	const bare = host.replace(WWW_PREFIX, "");
	return (
		rules.find(
			(rule) =>
				(rule.wildcard ? host.endsWith(`.${rule.host}`) : bare === rule.host) &&
				parsed.pathname.startsWith(rule.path)
		) ?? null
	);
}
