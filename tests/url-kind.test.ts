import { describe, expect, it } from "vitest";
import { resolveKind } from "../src/url-kind";

const small = (url: string, modelKind = "blog post"): string =>
	resolveKind("small", url, modelKind);

describe("resolveKind", () => {
	it("arxiv abs and pdf are paper", () => {
		expect(small("https://arxiv.org/abs/2401.00001")).toBe("paper");
		expect(small("https://arxiv.org/pdf/2401.00001")).toBe("paper");
		expect(small("https://arxiv.org/list/cs.AI/recent")).toBe("blog post");
	});

	it("github owner/repo is repo, github.com/orgs is not", () => {
		expect(small("https://github.com/obsidianmd/obsidian-api")).toBe("repo");
		expect(small("https://github.com/obsidianmd/obsidian-api/issues/1")).toBe("repo");
		expect(small("https://github.com/orgs/obsidianmd/people")).toBe("blog post");
		expect(small("https://github.com/obsidianmd")).toBe("blog post");
		expect(small("https://github.com/")).toBe("blog post");
	});

	it("youtu.be is video", () => {
		expect(small("https://youtu.be/dQw4w9WgXcQ")).toBe("video");
		expect(small("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("video");
		expect(small("https://youtu.be/")).toBe("blog post");
	});

	it("unknown host gives null", () => {
		expect(small("https://example.com/post")).toBe("blog post");
		expect(small("")).toBe("blog post");
		expect(small("not a url")).toBe("blog post");
	});

	it("non-small profile keeps the model kind", () => {
		expect(resolveKind("standard", "https://arxiv.org/abs/2401.00001", "tool")).toBe("tool");
	});
});
