import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";
import obsidianmd from "eslint-plugin-obsidianmd";

const typedRules = {
	"@typescript-eslint/no-unsafe-argument": "error",
	"@typescript-eslint/no-unsafe-assignment": "error",
	"@typescript-eslint/no-unsafe-call": "error",
	"@typescript-eslint/no-unsafe-member-access": "error",
	"@typescript-eslint/no-unsafe-return": "error",
	"@typescript-eslint/no-explicit-any": "error",
	"@typescript-eslint/no-base-to-string": "error",
};

// Tests and eval keep the core rule: their disables name it for type-position parameters.
const coreUnusedVars = { "no-unused-vars": "error", "@typescript-eslint/no-unused-vars": "off" };

export default defineConfig([
	globalIgnores(["node_modules", "main.js", "esbuild.config.mjs", "scripts/eval/.out"]),
	{ linterOptions: { reportUnusedDisableDirectives: "error" } },
	{
		languageOptions: {
			parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
		},
	},
	// The plugin's recommended config applies to plugin source only; tests and eval tooling are not Obsidian code.
	{ files: ["src/**/*.ts"], extends: [obsidianmd.configs.recommended] },
	{
		files: ["tests/**/*.ts", "scripts/eval/**/*.ts"],
		extends: [tseslint.configs.recommendedTypeChecked],
		rules: { ...js.configs.recommended.rules, ...typedRules, ...coreUnusedVars },
	},
	{
		files: ["src/**/*.ts"],
		rules: {
			...typedRules,
			"no-console": "error",
			"obsidianmd/ui/sentence-case": [
				"warn",
				{
					acronyms: ["KB", "API", "LLM", "URL", "AI", "OK"],
					brands: ["LinkVault", "Anthropic", "Claude", "Ollama", "OpenRouter"],
					allowAutoFix: true,
					ignoreRegex: ["^https?://"],
				},
			],
		},
	},
	{
		files: ["src/log.ts"],
		rules: { "no-console": ["error", { allow: ["error", "debug"] }] },
	},
	{
		files: ["scripts/eval/**/*.ts"],
		languageOptions: {
			globals: { console: "readonly", process: "readonly", fetch: "readonly", global: "writable" },
		},
	},
]);
