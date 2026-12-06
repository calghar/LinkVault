import { describe, expect, it } from "vitest";
import { fileURLToPath, URL } from "node:url";
import { loadFixtureVault } from "./fake-app";
import {
	buildStoryNote,
	cursorFirst,
	escapeDigestText,
	httpUrl,
	parseDigestStories,
	storyBlockId,
	storyNoteFileName,
	stripTemplater,
	unescapeDigestText,
	type DigestStory,
} from "../src/digest-story";

const DIGEST = loadFixtureVault(fileURLToPath(new URL("./fixtures/digest", import.meta.url)));
const SECURITY = DIGEST["Digest/2026-12-06/Security.md"];
const lineOf = (text: string, line: string): number => text.split("\n").indexOf(line);

const STORY: DigestStory = {
	title: "Title",
	feed: "Feed",
	url: "https://example.com/a",
	published: "Dec 06, 05:10 UTC",
	tldr: "A summary long enough to stand in for the extract call.",
	bullets: ["First fact.", "Second fact."],
	blockId: "story-abcdef",
	from: 0,
	to: 1,
};

// Mulberry32: a fixed seed keeps the generated cases the same on every run.
function rng(seed: number): () => number {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function randomText(next: () => number, alphabet: string, max: number): string {
	const length = Math.floor(next() * max);
	return Array.from({ length }, () => alphabet[Math.floor(next() * alphabet.length)]).join("");
}

// Each frontmatter line as key -> value, read with JSON.parse: a JSON string is a YAML scalar.
function frontmatter(note: string): Record<string, unknown> {
	const block = /^---\n([\s\S]*?)\n---\n/.exec(note);
	if (!block) throw new Error("no frontmatter");
	return Object.fromEntries(
		block[1].split("\n").map((line) => {
			const kv = /^(\w+): (".*")$/.exec(line);
			if (!kv) throw new Error(`not a single-line quoted property: ${line}`);
			return [kv[1], JSON.parse(kv[2]) as unknown];
		})
	);
}

describe("parseDigestStories", () => {
	const stories = parseDigestStories(SECURITY);

	it("splits a section note into one story per heading", () => {
		expect(stories.map((s) => s.title)).toEqual([
			"Price of $5 [beta] exploit kits drops",
			"Feed item without a valid link",
			"Survey of prompt injection",
			"Rollup of the week",
			"File share notice",
		]);
		const rollup = lineOf(SECURITY, "## Rollup of the week");
		expect(stories[3]).toMatchObject({ from: rollup, to: lineOf(SECURITY, "## File share notice") });
		expect(stories[4].to).toBe(SECURITY.split("\n").length);
	});

	it("reads a linked source line, the TL;DR and the details bullets", () => {
		expect(stories[0]).toEqual({
			title: "Price of $5 [beta] exploit kits drops",
			feed: "Example Feed",
			url: "https://news.example.com/p/exploit-kits",
			published: "Dec 06, 05:10 UTC",
			tldr: "Exploit kits sold for $5 now bundle a [beta] loader behind *escaped* markers.",
			bullets: [
				"Kits are sold on two forums.",
				"- A bullet that starts with a list marker.",
				"CVEs: [CVE-2026-0001](https://nvd.nist.gov/vuln/detail/CVE-2026-0001)",
			],
			blockId: "story-a1b2c3",
			from: lineOf(SECURITY, "## Price of \\$5 \\[beta\\] exploit kits drops"),
			to: lineOf(SECURITY, "## Feed item without a valid link"),
		});
	});

	it("an unlinked source line names the feed and has no URL", () => {
		expect(stories[1]).toMatchObject({
			feed: "Plain Feed",
			url: "",
			published: "Dec 06, 04:00 UTC",
			blockId: "story-d4e5f6",
		});
	});

	it("the summary-unavailable placeholder reads as no TL;DR, and also-links stay out of published", () => {
		expect(stories[2]).toMatchObject({
			feed: "Second Feed",
			url: "https://example.com/injection-survey",
			published: "Dec 06, 03:30 UTC",
			tldr: "",
			bullets: [],
			blockId: "story-0a0b0c",
		});
	});

	it("keeps a numeric block id suffix and strips the id from the TL;DR", () => {
		expect(stories[3]).toMatchObject({
			url: "https://example.org/rollup?a=1&b=2",
			tldr: "A second story whose id collided takes a numeric suffix in the generated note.",
			blockId: "story-a1b2c3-2",
		});
	});

	it("counts only http and https links as the URL", () => {
		expect(stories[4]).toMatchObject({ feed: "Odd Feed", url: "" });
		expect(httpUrl("javascript:alert(1)")).toBe("");
		expect(httpUrl("not a url")).toBe("");
		expect(httpUrl("http://example.com/x")).toBe("http://example.com/x");
	});

	it("ignores a link that is not at the start of the source line", () => {
		const note = "## T\nPlain Feed · Dec 06 · also: [Other](https://other.example.com/)\n\nText. ^story-123456\n";
		expect(parseDigestStories(note)[0]).toMatchObject({ feed: "Plain Feed", url: "", published: "Dec 06" });
	});
});

describe("digest escapes", () => {
	it("undoes every escaped character and a leading list marker", () => {
		expect(unescapeDigestText(String.raw`\\ \` \* \_ \< \> \$ \[ \] \^ \|`)).toBe("\\ ` * _ < > $ [ ] ^ |");
		expect(unescapeDigestText(String.raw`\- item`)).toBe("- item");
		expect(unescapeDigestText(String.raw`\+ item`)).toBe("+ item");
		expect(unescapeDigestText(String.raw`12\. item`)).toBe("12. item");
		expect(unescapeDigestText(String.raw`68\-year-old`)).toBe("68-year-old");
		expect(unescapeDigestText(String.raw`250\+ extensions`)).toBe("250+ extensions");
		expect(unescapeDigestText(String.raw`\.env leak`)).toBe(".env leak");
		expect(unescapeDigestText(String.raw`\) aside`)).toBe(") aside");
		expect(unescapeDigestText(String.raw`a \- b`)).toBe(String.raw`a \- b`);
		expect(unescapeDigestText(String.raw`\\-`)).toBe(String.raw`\-`);
	});

	it("escape then unescape returns the input", () => {
		const next = rng(7);
		for (let i = 0; i < 2000; i++) {
			const text = randomText(next, "\\`*_<>$[]^|-+.)1 ab", 12);
			expect(unescapeDigestText(escapeDigestText(text))).toBe(text);
		}
	});
});

describe("storyBlockId", () => {
	it("reads only story block subpaths", () => {
		expect(storyBlockId("#^story-38d683")).toBe("story-38d683");
		expect(storyBlockId("#^story-38d683-2")).toBe("story-38d683-2");
		expect(storyBlockId("#^other-38d683")).toBeNull();
		expect(storyBlockId("#Heading")).toBeNull();
		expect(storyBlockId("")).toBeNull();
	});
});

describe("cursorFirst", () => {
	it("moves the first match to the front and keeps the rest in order", () => {
		expect(cursorFirst([1, 2, 3, 4], (n) => n === 3)).toEqual([3, 1, 2, 4]);
		expect(cursorFirst([1, 2, 3], (n) => n === 1)).toEqual([1, 2, 3]);
		expect(cursorFirst([1, 2, 3], () => false)).toEqual([1, 2, 3]);
	});
});

describe("stripTemplater", () => {
	it("a split delimiter does not reassemble", () => {
		expect(stripTemplater("<<%%")).toBe("");
		expect(stripTemplater("<<%%>>")).toBe("<>");
		expect(stripTemplater("a<<%% tp.file.title %%>>b")).toBe("a tp.file.title b");
		expect(stripTemplater("<%%>>")).toBe(">");
	});

	it("leaves no delimiter in any input", () => {
		const next = rng(11);
		for (let i = 0; i < 2000; i++) {
			const out = stripTemplater(randomText(next, "<%> a", 16));
			expect(out).not.toContain("<%");
			expect(out).not.toContain("%>");
		}
	});
});

describe("storyNoteFileName", () => {
	it("drops characters a file name cannot hold and leading dots", () => {
		expect(storyNoteFileName('a: b # c "d" [e] | f / g')).toBe("a b c d e f g.md");
		expect(storyNoteFileName(".env files leak")).toBe("env files leak.md");
		expect(storyNoteFileName("...")).toBe("story.md");
	});
});

describe("buildStoryNote", () => {
	it("writes the clipper properties, then TL;DR, bullets and source", () => {
		expect(buildStoryNote(STORY)).toBe(
			[
				"---",
				'url: "https://example.com/a"',
				'title: "Title"',
				'description: "A summary long enough to stand in for the extract call."',
				'site: "Feed"',
				'published: "Dec 06, 05:10 UTC"',
				"---",
				"",
				"A summary long enough to stand in for the extract call.",
				"",
				"- First fact.",
				"- Second fact.",
				"",
				"[Source](https://example.com/a)",
				"",
			].join("\n")
		);
	});

	it("round-trips hostile titles through the YAML", () => {
		for (const title of ['a: b # c', 'say "hi"', "it's", "line\nbreak", "---", "- [x] | ^id", "\\u0041 \\"]) {
			const fm = frontmatter(buildStoryNote({ ...STORY, title, feed: title, published: title }));
			expect(fm).toEqual({ url: STORY.url, title, description: STORY.tldr, site: title, published: title });
		}
	});

	it("omits description when the summary is unavailable", () => {
		const note = buildStoryNote({ ...STORY, tldr: "", bullets: [] });
		expect(Object.keys(frontmatter(note))).toEqual(["url", "title", "site", "published"]);
		expect(note.endsWith('---\n\n[Source](https://example.com/a)\n')).toBe(true);
	});

	it("leaves no Templater delimiter after split input in any field", () => {
		const split = "x<<%% tp.system.prompt() %%>>y";
		const note = buildStoryNote({
			...STORY,
			title: split,
			feed: split,
			published: split,
			tldr: split,
			bullets: [split, "<<%%"],
			url: `https://example.com/${split}`,
		});
		expect(note).not.toContain("<%");
		expect(note).not.toContain("%>");
		expect(frontmatter(note).title).toBe("x tp.system.prompt() y");
	});

	it("escapes body text so it renders as plain text, and a ) in the URL", () => {
		const note = buildStoryNote({
			...STORY,
			url: "https://example.com/a_(b)",
			tldr: "![img](https://tracker.example/x.png) and <iframe> with $math$",
			bullets: ["- nested"],
		});
		expect(note).toContain(String.raw`!\[img\](https://tracker.example/x.png) and \<iframe\> with \$math\$`);
		expect(note).toContain(String.raw`- \- nested`);
		expect(note).toContain("[Source](https://example.com/a_(b%29)");
		expect(frontmatter(note).description).toBe("![img](https://tracker.example/x.png) and <iframe> with $math$");
	});
});
