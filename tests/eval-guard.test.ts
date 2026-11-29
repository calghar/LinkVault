import { describe, expect, it } from "vitest";
import { candidateToVerify, guardedReply, isYes, linkOf, verifyPrompt } from "../scripts/eval/guard";

const NAMES = ["AI-Security", "MCP-Security"];

describe("candidateToVerify", () => {
	it("verifies nothing for the none arm", () => {
		expect(candidateToVerify("none", "AI-Security", NAMES)).toBeNull();
	});

	it("unconfirmed arm checks bare names and NEW naming a note, not MATCH or NONE", () => {
		expect(candidateToVerify("unconfirmed", "ai-security", NAMES)).toBe("AI-Security");
		expect(candidateToVerify("unconfirmed", "NEW: mcp-security", NAMES)).toBe("MCP-Security");
		expect(candidateToVerify("unconfirmed", "NEW: Cycling", NAMES)).toBeNull();
		expect(candidateToVerify("unconfirmed", "MATCH: AI-Security", NAMES)).toBeNull();
		expect(candidateToVerify("unconfirmed", "NONE", NAMES)).toBeNull();
	});

	it("every arm also checks MATCH but not an unknown name", () => {
		expect(candidateToVerify("every", "MATCH: MCP-Security", NAMES)).toBe("MCP-Security");
		expect(candidateToVerify("every", "MATCH: Cycling", NAMES)).toBeNull();
	});
});

describe("verification helpers", () => {
	it("reads YES case-insensitively and rejects anything else", () => {
		expect(isYes(" yes.")).toBe(true);
		expect(isYes("NO")).toBe(false);
		expect(isYes("")).toBe(false);
	});

	it("maps the verdict to a reply the parser accepts", () => {
		expect(guardedReply("AI-Security", true)).toBe("MATCH: AI-Security");
		expect(guardedReply("AI-Security", false)).toBe("NONE");
	});

	it("takes the link line from a match prompt and builds the plan's verification prompt", () => {
		const link = linkOf('Files:\nx\n\nLink: "Title — key; points [paper, ai]"\n\nReply');
		expect(link).toBe("Title — key; points [paper, ai]");
		expect(verifyPrompt(link ?? "", "AI-Security — attacks")).toBe(
			'A saved link: "Title — key; points [paper, ai]"\n\nA knowledge-base file: AI-Security — attacks\n\nIs the link\'s main subject covered by this file? Reply with one word: YES or NO.'
		);
		expect(linkOf("no link here")).toBeNull();
	});
});
