import {
	setRequestUrl,
	type RequestOptions,
	type RequestResponse,
} from "./obsidian.stub";

export interface ScriptedLLM {
	requests: RequestOptions[];
	// Request bodies as sent, in order.
	bodies(): string[];
}

// Serves `replies` in order as Ollama responses; a RequestResponse is passed through as-is
// (for error statuses). Requests beyond the queue reject.
export function scriptLLM(replies: (string | RequestResponse)[]): ScriptedLLM {
	const queue = [...replies];
	const requests: RequestOptions[] = [];
	setRequestUrl((options) => {
		requests.push(options);
		const next = queue.shift();
		if (next === undefined) {
			return Promise.reject(new Error("scripted LLM has no reply left"));
		}
		return Promise.resolve(
			typeof next === "string"
				? { status: 200, json: { response: next } }
				: next
		);
	});
	return { requests, bodies: () => requests.map((r) => r.body ?? "") };
}
