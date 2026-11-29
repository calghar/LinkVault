import { App, requestUrl, type RequestUrlParam } from "obsidian";
import { isValidKeepAlive, type LinkVaultSettings } from "./settings";
import { OPENAI_COMPAT_SECRET_ID, readApiKey } from "./secrets";

export type LLMErrorCode =
	| "auth_failed"
	| "rate_limited"
	| "network_error"
	| "server_error"
	| "model_not_found"
	| "context_limit"
	| "secret_unavailable";

export class LLMError extends Error {
	code: LLMErrorCode;
	retryable: boolean;
	// HTTP status when the error came from a reply, set by `send`.
	status?: number;

	constructor(message: string, code: LLMErrorCode, retryable = false) {
		super(message);
		this.name = "LLMError";
		this.code = code;
		this.retryable = retryable;
	}
}

export type JsonSchema = Record<string, unknown>;

// Only Ollama reads `format`; the other providers ignore it.
export interface AskOptions {
	format?: JsonSchema;
}

export interface LLMProvider {
	ask(prompt: string, options?: AskOptions): Promise<string>;
	testConnection(): Promise<boolean>;
}

function parseErrorResponse(status: number, body: string): LLMError {
	if (status === 401 || status === 403) {
		return new LLMError(
			`Authentication failed (${status}): ${body}`,
			"auth_failed"
		);
	}
	if (status === 429) {
		return new LLMError(
			"Rate limited. Please wait and try again.",
			"rate_limited",
			true
		);
	}
	if (status === 404) {
		return new LLMError(
			`Model not found: ${body}`,
			"model_not_found"
		);
	}
	if (status >= 500) {
		return new LLMError(
			`Server error (${status}): ${body}`,
			"server_error",
			true
		);
	}
	if (body.toLowerCase().includes("context length") ||
		body.toLowerCase().includes("too many tokens")) {
		return new LLMError(
			"Input exceeds model context limit.",
			"context_limit"
		);
	}
	return new LLMError(
		`Request failed (${status}): ${body}`,
		"server_error"
	);
}

const HTTP_CLIENT_ERROR_MIN = 400;
const HTTP_SERVER_ERROR_MIN = 500;
const HTTP_TOO_MANY_REQUESTS = 429;

function isSchemaRejection(err: unknown): boolean {
	if (!(err instanceof LLMError) || err.status === undefined) return false;
	return (
		err.status >= HTTP_CLIENT_ERROR_MIN &&
		err.status < HTTP_SERVER_ERROR_MIN &&
		err.status !== HTTP_TOO_MANY_REQUESTS
	);
}

function classifyError(err: unknown): LLMError {
	if (err instanceof LLMError) return err;
	const msg = err instanceof Error ? err.message : String(err);
	if (
		msg.includes("ECONNREFUSED") ||
		msg.includes("Failed to fetch") ||
		msg.includes("net::")
	) {
		return new LLMError(
			`Network error: ${msg}`,
			"network_error",
			true
		);
	}
	return new LLMError(msg, "server_error");
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
	const MAX_RETRIES = 3;
	const BASE_DELAY = 1000;
	let lastError: LLMError | undefined;

	for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
		try {
			return await fn();
		} catch (err) {
			lastError = classifyError(err);
			if (!lastError.retryable || attempt === MAX_RETRIES) {
				throw lastError;
			}
			const delay =
				BASE_DELAY * Math.pow(2, attempt) +
				Math.random() * 500;
			await new Promise((r) => activeWindow.setTimeout(r, delay));
		}
	}
	throw lastError ?? new LLMError("Unknown error after retries", "server_error");
}

// Resolves the provider API key from the secret store. Distinguishes a missing key
// ("not configured") from a store that fails to read ("could not read stored key").
function readSecret(app: App, providerName: string, id?: string): string | null {
	try {
		return readApiKey(app, id);
	} catch (err) {
		throw new LLMError(
			`Could not read stored ${providerName} key: ${err instanceof Error ? err.message : String(err)}`,
			"secret_unavailable"
		);
	}
}

function resolveApiKey(app: App, providerName: string): string {
	const key = readSecret(app, providerName);
	if (key === null) {
		throw new LLMError(
			`${providerName} API key is not configured.`,
			"auth_failed"
		);
	}
	return key;
}

// One request: transport errors and non-200 statuses become LLMError; `pick` extracts the
// reply text and a non-string result is a format error. Without `pick` it returns "".
async function send<T = unknown>(
	params: Omit<RequestUrlParam, "throw">,
	name = "",
	pick?: (json: T | undefined) => unknown
): Promise<string> {
	let response;
	try {
		response = await requestUrl({ ...params, throw: false });
	} catch (err) {
		throw classifyError(err);
	}
	if (response.status !== 200) {
		throw Object.assign(
			parseErrorResponse(
				response.status,
				JSON.stringify(response.json ?? response.text)
			),
			{ status: response.status }
		);
	}
	if (!pick) return "";
	const text = pick(response.json as T | undefined);
	if (typeof text !== "string") {
		throw new LLMError(`Unexpected ${name} response format.`, "server_error");
	}
	return text;
}

class AnthropicProvider implements LLMProvider {
	constructor(
		private readonly app: App,
		private readonly settings: LinkVaultSettings
	) {}

	private get baseUrl(): string {
		return (
			this.settings.customBaseUrl?.replace(/\/+$/, "") ||
			"https://api.anthropic.com"
		);
	}

	async ask(prompt: string): Promise<string> {
		const apiKey = resolveApiKey(this.app, "Anthropic");
		return withRetry(() =>
			send<{ content?: { text?: string }[] }>(
				{
					url: `${this.baseUrl}/v1/messages`,
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						"x-api-key": apiKey,
						"anthropic-version": "2023-06-01",
					},
					body: JSON.stringify({
						model: this.settings.model,
						max_tokens: this.settings.maxTokens,
						messages: [{ role: "user", content: prompt }],
					}),
				},
				"Anthropic",
				(json) => json?.content?.[0]?.text
			)
		);
	}

	async testConnection(): Promise<boolean> {
		const apiKey = resolveApiKey(this.app, "Anthropic");
		await send({
			url: `${this.baseUrl}/v1/messages`,
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"x-api-key": apiKey,
				"anthropic-version": "2023-06-01",
			},
			body: JSON.stringify({
				model: this.settings.model,
				max_tokens: 1,
				messages: [{ role: "user", content: "Hi" }],
			}),
		});
		return true;
	}
}

class OllamaProvider implements LLMProvider {
	constructor(private readonly settings: LinkVaultSettings) {}

	private get host(): string {
		return ollamaHost(this.settings);
	}

	// Empty or invalid sends nothing. A bare integer goes as a number: Ollama reads that as seconds.
	private get keepAlive(): { keep_alive?: string | number } {
		const value = this.settings.ollamaKeepAlive;
		if (!isValidKeepAlive(value)) return {};
		const seconds = Number(value);
		return { keep_alive: Number.isInteger(seconds) ? seconds : value };
	}

	// A schema an older server rejects with a 4xx is resent once without it; 429 is a rate limit.
	async ask(prompt: string, options?: AskOptions): Promise<string> {
		const format = options?.format;
		try {
			return await this.generate(prompt, format);
		} catch (err) {
			if (format && isSchemaRejection(err)) return this.generate(prompt);
			throw err;
		}
	}

	private generate(prompt: string, format?: JsonSchema): Promise<string> {
		return withRetry(() =>
			send<{ response?: string }>(
				{
					url: `${this.host}/api/generate`,
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						model: this.settings.model,
						prompt: prompt,
						stream: false,
						// Left out: temperature defaults to 0.7 on a classification
						// task, num_ctx to the server's 4096, maxTokens to nothing.
						options: {
							temperature: 0,
							num_ctx: this.settings.ollamaNumCtx,
							num_predict: this.settings.maxTokens,
						},
						...(format && { format }),
						...this.keepAlive,
					}),
				},
				"Ollama",
				(json) => json?.response
			)
		);
	}

	async testConnection(): Promise<boolean> {
		await send({ url: `${this.host}/api/tags`, method: "GET" });
		return true;
	}
}

class OpenRouterProvider implements LLMProvider {
	constructor(
		private readonly app: App,
		private readonly settings: LinkVaultSettings
	) {}

	private get baseUrl(): string {
		return (
			this.settings.customBaseUrl?.replace(/\/+$/, "") ||
			"https://openrouter.ai/api/v1"
		);
	}

	async ask(prompt: string): Promise<string> {
		const apiKey = resolveApiKey(this.app, "OpenRouter");
		return withRetry(() =>
			send<{ choices?: { message?: { content?: string } }[] }>(
				{
					url: `${this.baseUrl}/chat/completions`,
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						Authorization: `Bearer ${apiKey}`,
					},
					body: JSON.stringify({
						model: this.settings.model,
						max_tokens: this.settings.maxTokens,
						messages: [
							{ role: "user", content: prompt },
						],
					}),
				},
				"OpenRouter",
				(json) => json?.choices?.[0]?.message?.content
			)
		);
	}

	async testConnection(): Promise<boolean> {
		const apiKey = resolveApiKey(this.app, "OpenRouter");
		await send({
			url: `${this.baseUrl}/chat/completions`,
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Authorization: `Bearer ${apiKey}`,
			},
			body: JSON.stringify({
				model: this.settings.model,
				max_tokens: 1,
				messages: [{ role: "user", content: "Hi" }],
			}),
		});
		return true;
	}
}

// Any server speaking /chat/completions (LM Studio, llama.cpp, vLLM, Ollama /v1, MLX).
// The key is optional and has its own secret id.
class OpenAICompatibleProvider implements LLMProvider {
	constructor(
		private readonly app: App,
		private readonly settings: LinkVaultSettings
	) {}

	private request(prompt: string, maxTokens: number, extra: object = {}) {
		const key = readSecret(this.app, "OpenAI-compatible", OPENAI_COMPAT_SECRET_ID);
		const { model } = this.settings;
		return {
			url: `${this.settings.openaiCompatBaseUrl.replace(/\/+$/, "")}/chat/completions`,
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				...(key !== null && { Authorization: `Bearer ${key}` }),
			},
			body: JSON.stringify({
				...(model !== "" && { model }),
				max_tokens: maxTokens,
				...extra,
				messages: [{ role: "user", content: prompt }],
			}),
		};
	}

	async ask(prompt: string): Promise<string> {
		const params = this.request(prompt, this.settings.maxTokens, { temperature: 0 });
		return withRetry(() =>
			send<{ choices?: { message?: { content?: string } }[] }>(
				params,
				"OpenAI-compatible",
				(json) => json?.choices?.[0]?.message?.content
			)
		);
	}

	async testConnection(): Promise<boolean> {
		await send(this.request("Hi", 1));
		return true;
	}
}

// Ollama is the only provider the plugin sends a window to; the HTTP ones report an explicit
// context_limit error instead. Null means there is nothing to check a prompt against.
export function configuredContextWindow(
	settings: LinkVaultSettings
): number | null {
	return settings.provider === "ollama" ? settings.ollamaNumCtx : null;
}

function ollamaHost(settings: LinkVaultSettings): string {
	return settings.ollamaHost.replace(/\/+$/, "");
}

const SMALL_MODEL_MAX_BILLIONS = 8;
const MILLIONS_IN_BILLIONS = 0.001;
const CONTEXT_LENGTH_SUFFIX = ".context_length";

export interface OllamaModelInfo {
	contextLength: number | null;
	billions: number | null;
}

// Reads an /api/show payload; whatever is absent or malformed comes back null, so no hint follows.
export function parseOllamaModelInfo(show: unknown): OllamaModelInfo {
	const payload = (show ?? {}) as {
		details?: { parameter_size?: unknown } | null;
		model_info?: unknown;
	};
	const info =
		typeof payload.model_info === "object" && payload.model_info !== null
			? Object.entries(payload.model_info)
			: [];
	const window = info.find(
		([key, value]) =>
			key.endsWith(CONTEXT_LENGTH_SUFFIX) &&
			typeof value === "number" &&
			value > 0
	);
	const size = /^(\d+(?:\.\d+)?)\s*([bm])$/i.exec(
		String(payload.details?.parameter_size ?? "").trim()
	);
	const unit = size?.[2]?.toLowerCase() === "m" ? MILLIONS_IN_BILLIONS : 1;
	return {
		contextLength: window ? (window[1] as number) : null,
		billions: size?.[1] ? Number.parseFloat(size[1]) * unit : null,
	};
}

// Pure: `tags` is an /api/tags payload, `show` an /api/show payload. Never changes a setting.
export function capabilityHints(
	settings: LinkVaultSettings,
	tags: unknown,
	show: unknown
): string[] {
	const models = (tags as { models?: unknown } | null)?.models;
	if (!Array.isArray(models)) return [];
	const names = (models as { name?: unknown }[]).map((m) => m?.name);
	const { model } = settings;
	if (!names.includes(model) && !names.includes(`${model}:latest`)) {
		return [`Model "${model}" is not installed on this Ollama host. Run: ollama pull ${model}`];
	}

	const { contextLength, billions } = parseOllamaModelInfo(show);
	const hints: string[] = [];
	if (contextLength !== null && settings.ollamaNumCtx > contextLength) {
		hints.push(
			`Context window ${settings.ollamaNumCtx} is above the model's limit of ${contextLength}. Lower it.`
		);
	}
	if (
		billions !== null &&
		billions <= SMALL_MODEL_MAX_BILLIONS &&
		settings.modelProfile !== "small"
	) {
		hints.push(
			`This is a small model (${billions} billion parameters). Try the "Small local model" profile.`
		);
	}
	return hints;
}

async function ollamaJson(url: string, body?: object): Promise<unknown> {
	try {
		const response = await requestUrl({
			url,
			method: body ? "POST" : "GET",
			headers: { "Content-Type": "application/json" },
			body: body && JSON.stringify(body),
			throw: false,
		});
		return response.status === 200 ? response.json : null;
	} catch {
		return null;
	}
}

// Best effort: an unreachable endpoint or an unexpected payload gives no hints.
export async function ollamaCapabilityHints(
	settings: LinkVaultSettings
): Promise<string[]> {
	const host = ollamaHost(settings);
	const tags = await ollamaJson(`${host}/api/tags`);
	const show = await ollamaJson(`${host}/api/show`, { model: settings.model });
	return capabilityHints(settings, tags, show);
}

export function createProvider(
	app: App,
	settings: LinkVaultSettings
): LLMProvider {
	switch (settings.provider) {
		case "anthropic":
			return new AnthropicProvider(app, settings);
		case "ollama":
			return new OllamaProvider(settings);
		case "openrouter":
			return new OpenRouterProvider(app, settings);
		case "openai-compatible":
			return new OpenAICompatibleProvider(app, settings);
		default: {
			const _exhaustive: never = settings.provider;
			throw new Error(`Unknown LLM provider: ${String(_exhaustive)}`);
		}
	}
}
