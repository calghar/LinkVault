import type { App } from "obsidian";
import {
	createProvider,
	LLMError,
	OpenAICompatibleProvider,
	ollamaCapabilityHints,
	type LLMProvider,
} from "./llm";
import type { LinkVaultSettings } from "./settings";

// The provider for file and section matching: `main` unless a routing model is set.
export function createRoutingProvider(
	app: App,
	settings: LinkVaultSettings,
	main: LLMProvider
): LLMProvider {
	const model = settings.routingModel.trim();
	return model === "" ? main : createProvider(app, { ...settings, model });
}

function describeError(err: unknown): string {
	return err instanceof LLMError ? `${err.code}: ${err.message}` : String(err);
}

async function modelLines(
	provider: LLMProvider,
	settings: LinkVaultSettings
): Promise<string[]> {
	await provider.testConnection();
	const hints = settings.provider === "ollama" ? await ollamaCapabilityHints(settings) : [];
	const tested =
		provider instanceof OpenAICompatibleProvider ? [`Model: ${provider.testedModel}`] : [];
	return [...tested, ...hints];
}

// Test Connection output: the main model, then the routing model when one is set.
export async function testConnectionLines(
	app: App,
	settings: LinkVaultSettings
): Promise<string[]> {
	const lines = ["Connection successful", ...(await modelLines(createProvider(app, settings), settings))];
	const routing = settings.routingModel.trim();
	if (routing === "") return lines;
	const routed = { ...settings, model: routing };
	try {
		return [...lines, `Routing model: ${routing}`, ...(await modelLines(createProvider(app, routed), routed))];
	} catch (err) {
		throw new Error(`Routing model "${routing}" failed: ${describeError(err)}`);
	}
}
