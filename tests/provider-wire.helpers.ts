import { afterEach, beforeEach, expect, vi } from "vitest";
// Imported by path, not as "obsidian": see provider.test.ts.
import {
	setRequestUrl,
	type RequestOptions,
	type RequestResponse,
} from "./obsidian.stub";
import { createProvider, LLMError } from "../src/llm";
import type { LLMProvider } from "../src/llm";
import { DEFAULT_SETTINGS, type LinkVaultSettings } from "../src/settings";

export const PROMPT = "Classify this link.";
export const API_KEY = "test-key-123";
// 1 attempt plus MAX_RETRIES (3) in withRetry.
export const RETRY_ATTEMPTS = 4;

export const wire = {
	key: API_KEY as string | null,
	calls: [] as RequestOptions[],
	reply: (() => Promise.resolve({ status: 200 })) as () => Promise<RequestResponse>,
};

const fakeApp = {
	secretStorage: {
		getSecret: (): string | null => wire.key,
		setSecret: (): void => undefined,
	},
} as unknown as import("obsidian").App;

export function providerFor(
	overrides: Partial<LinkVaultSettings>
): LLMProvider {
	return createProvider(fakeApp, {
		...DEFAULT_SETTINGS,
		model: "test-model",
		maxTokens: 300,
		ollamaNumCtx: 8192,
		ollamaHost: "http://localhost:11434",
		customBaseUrl: "",
		...overrides,
	});
}

export function replyWith(response: RequestResponse): void {
	wire.reply = () => Promise.resolve(response);
}

export function failWith(message: string): void {
	wire.reply = () => Promise.reject(new Error(message));
}

// The call starts here and its rejection is handled before the retry sleeps run.
export async function rejection(start: () => Promise<unknown>): Promise<LLMError> {
	const settled = start().then(
		() => null,
		(err: unknown) => err
	);
	await vi.runAllTimersAsync();
	const err = await settled;
	expect(err).toBeInstanceOf(LLMError);
	return err as LLMError;
}

// Call once at the top of a test file: fake timers, activeWindow, requestUrl capture.
export function setupWire(): void {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal("activeWindow", {
			setTimeout: (fn: () => void, ms: number) =>
				globalThis.setTimeout(fn, ms),
		});
		wire.key = API_KEY;
		wire.calls = [];
		replyWith({ status: 200, json: {} });
		setRequestUrl((options) => {
			wire.calls.push(options);
			return wire.reply();
		});
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});
}
