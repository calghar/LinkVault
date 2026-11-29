import { parseMatchReply } from "../../src/match";

// none = accept replies as shipped; unconfirmed = verify bare names and NEW naming a note; every = also MATCH.
export const GUARD_ARMS = ["none", "unconfirmed", "every"] as const;
export type GuardArm = (typeof GUARD_ARMS)[number];

export const verifyPrompt = (link: string, candidate: string): string =>
	`A saved link: "${link}"\n\nA knowledge-base file: ${candidate}\n\nIs the link's main subject covered by this file? Reply with one word: YES or NO.`;

export const isYes = (reply: string): boolean => reply.trim().toUpperCase().startsWith("YES");

// The `Link: "title — keypoints"` line every match prompt carries.
export const linkOf = (prompt: string): string | null => /^Link: "(.*)"$/m.exec(prompt)?.[1] ?? null;

// Reply the plugin sees after the verdict: NONE when rejected, MATCH when confirmed.
export const guardedReply = (name: string, confirmed: boolean): string =>
	confirmed ? `MATCH: ${name}` : "NONE";

// The candidate a reply names that the arm wants verified, or null.
export function candidateToVerify(arm: GuardArm, reply: string, names: string[]): string | null {
	if (arm === "none") return null;
	const parsed = parseMatchReply(reply, names);
	if (parsed.kind === "none") return null;
	if (parsed.kind === "new") {
		return names.find((n) => n.toLowerCase() === parsed.name.toLowerCase()) ?? null;
	}
	const explicit = reply.trim().toUpperCase().startsWith("MATCH:");
	return explicit && arm === "unconfirmed" ? null : parsed.name;
}
