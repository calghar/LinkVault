import { App } from "obsidian";

// Fixed id for the provider API key. Must be lowercase alphanumeric with optional dashes.
export const SECRET_ID = "linkvault-api-key";

// Separate id so a cloud key is never sent to a local or LAN OpenAI-compatible server.
export const OPENAI_COMPAT_SECRET_ID = "linkvault-openai-compat-key";

// Returns the stored key, or null when unset. The store has no delete, so an empty
// string is treated as "unset" (see clearApiKey).
export function readApiKey(app: App, id = SECRET_ID): string | null {
	const value = app.secretStorage.getSecret(id);
	return value !== null && value.length > 0 ? value : null;
}

// Writes the key to the secret store. Throws if the store rejects the write.
export function writeApiKey(app: App, value: string, id = SECRET_ID): void {
	app.secretStorage.setSecret(id, value);
}

// Clears the key. The store exposes no delete, so an empty value stands in for "unset".
export function clearApiKey(app: App, id = SECRET_ID): void {
	app.secretStorage.setSecret(id, "");
}
