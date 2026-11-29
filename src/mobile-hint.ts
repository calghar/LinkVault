import type { LinkVaultSettings } from "./settings";

const LOOPBACK_HOSTS = ["localhost", "127.0.0.1"];
const SCHEME_PREFIX = /^[a-z][a-z\d+.-]*:\/\//i;

export const MOBILE_HOST_HINT =
	"On a phone or tablet, localhost is the device itself. Use the LAN address of the computer that runs the server.";

function hostnameOf(address: string): string {
	try {
		return new URL(SCHEME_PREFIX.test(address) ? address : `http://${address}`).hostname;
	} catch {
		return "";
	}
}

export function needsMobileHostHint(
	settings: Pick<LinkVaultSettings, "provider" | "ollamaHost" | "openaiCompatBaseUrl">,
	isMobile: boolean
): boolean {
	if (!isMobile) return false;
	const address =
		settings.provider === "ollama"
			? settings.ollamaHost
			: settings.provider === "openai-compatible"
				? settings.openaiCompatBaseUrl
				: null;
	return address !== null && LOOPBACK_HOSTS.includes(hostnameOf(address));
}
