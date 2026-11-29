import type { LinkVaultSettings } from "./settings";

const LOG_PREFIX = "[LinkVault]";

// The only console access in the plugin; failures always log, debug output needs debugMode.
export function logError(...args: unknown[]): void {
	console.error(LOG_PREFIX, ...args);
}

export function logDebug(settings: Pick<LinkVaultSettings, "debugMode">, ...args: unknown[]): void {
	if (settings.debugMode) {
		console.debug(LOG_PREFIX, ...args);
	}
}
