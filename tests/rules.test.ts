import { describe, expect, it } from "vitest";
import { matchRule, parseRules } from "../src/rules";

const match = (text: string, url: string) => matchRule(parseRules(text).rules, url);

describe("routing rules", () => {
	it("basic", () => {
		const { rules, errors } = parseRules("github.com -> Tools-Resources");
		expect(errors).toEqual([]);
		expect(rules).toEqual([
			{ host: "github.com", wildcard: false, path: "", note: "Tools-Resources", section: null },
		]);
		expect(matchRule(rules, "https://github.com/a/b")?.note).toBe("Tools-Resources");
		expect(matchRule(rules, "https://gitlab.com/a/b")).toBeNull();
		expect(matchRule(rules, "https://notgithub.com/a")).toBeNull();
		expect(matchRule(rules, "")).toBeNull();
	});

	it("with-section", () => {
		const { rules } = parseRules("arxiv.org -> AI-Security > Notable Papers");
		expect(rules[0]).toMatchObject({ note: "AI-Security", section: "Notable Papers" });
	});

	it("comment", () => {
		const text = "# all repos\n\ngithub.com -> Tools # trailing\n  # indented\nc.dev -> C# Notes\n";
		const { rules, errors } = parseRules(text);
		expect(errors).toEqual([]);
		expect(rules.map((r) => r.note)).toEqual(["Tools", "C# Notes"]);
	});

	it("wildcard-subdomain", () => {
		const text = "*.example.com -> Docs";
		expect(match(text, "https://docs.example.com/x")?.note).toBe("Docs");
		expect(match(text, "https://a.b.example.com/")?.note).toBe("Docs");
		expect(match(text, "https://www.example.com/")?.note).toBe("Docs");
		expect(match(text, "https://example.com/")).toBeNull();
		expect(match(text, "https://badexample.com/")).toBeNull();
	});

	it("www-ignored", () => {
		expect(match("www.example.com -> A", "https://example.com/")?.note).toBe("A");
		expect(match("example.com -> A", "https://WWW.Example.COM/p")?.note).toBe("A");
		expect(match("example.com -> A", "https://docs.example.com/")).toBeNull();
	});

	it("path-prefix", () => {
		const text = "github.com/example-org -> Org";
		expect(match(text, "https://github.com/example-org/repo")?.note).toBe("Org");
		expect(match(text, "https://github.com/other/repo")).toBeNull();
		expect(match(text, "https://github.com/")).toBeNull();
	});

	it("first-match-wins", () => {
		const text = "github.com/example-org -> Org\ngithub.com -> Tools\n*.com -> Any";
		expect(match(text, "https://github.com/example-org/r")?.note).toBe("Org");
		expect(match(text, "https://github.com/other/r")?.note).toBe("Tools");
		expect(match("github.com -> Tools\ngithub.com/example-org -> Org", "https://github.com/example-org/r")?.note).toBe("Tools");
	});

	it("bad-line-reported", () => {
		const text = [
			"github.com -> Tools",
			"no arrow here",
			"# comment",
			"*.com -> TooBroad",
			"example.org ->",
			"example.org -> Note >",
			"ok.dev -> Fine",
		].join("\n");
		const { rules, errors } = parseRules(text);
		expect(rules.map((r) => r.host)).toEqual(["github.com", "ok.dev"]);
		expect(errors.map((e) => [e.line, e.reason])).toEqual([
			[2, 'missing "->"'],
			[4, "invalid pattern"],
			[5, "missing note"],
			[6, "missing section"],
		]);
	});
});
