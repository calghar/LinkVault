import { describe, it, expect } from "vitest";
import { extractJSON, parseTags, renderPrompt } from "../src/processor";

describe("extractJSON", () => {
	it("fenced JSON", () => {
		const raw = '```json\n{"title": "A", "kind": "tool"}\n```';
		expect(extractJSON(raw)).toEqual({ title: "A", kind: "tool" });
	});

	it("prose-wrapped JSON", () => {
		const raw = 'Sure, here it is: {"title": "A"} Hope that helps.';
		expect(extractJSON(raw)).toEqual({ title: "A" });
	});

	it("array value flattened to comma string", () => {
		const raw = '{"tags": ["a", "b", "c"], "count": 2}';
		expect(extractJSON(raw)).toEqual({ tags: "a,b,c", count: "2" });
	});

	it("invalid returns null", () => {
		expect(extractJSON("no json here")).toBeNull();
		expect(extractJSON("{not json}")).toBeNull();
	});
});

describe("renderPrompt", () => {
	it("replaces known variables", () => {
		expect(
			renderPrompt("{{title}} / {{title}} / {{content}}", {
				title: "T",
				content: "C",
			})
		).toBe("T / T / C");
	});

	it("unknown variable kept verbatim", () => {
		expect(renderPrompt("{{title}} {{nope}}", { title: "T" })).toBe(
			"T {{nope}}"
		);
	});
});

describe("parseTags", () => {
	it("array-derived comma string", () => {
		expect(parseTags("a,b,c")).toEqual(["a", "b", "c"]);
	});

	it("comma string with spaces", () => {
		expect(parseTags(" a , b ,, c ")).toEqual(["a", "b", "c"]);
	});

	it("undefined gives empty list", () => {
		expect(parseTags(undefined)).toEqual([]);
	});
});
