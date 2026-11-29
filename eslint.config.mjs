import js from "@eslint/js";
import tsparser from "@typescript-eslint/parser";
import obsidianmd from "eslint-plugin-obsidianmd";

export default [
	{
		ignores: ["node_modules/**", "main.js", "esbuild.config.mjs", "eval/.out/**"],
	},
	{
		files: ["src/**/*.ts"],
		plugins: { obsidianmd },
		languageOptions: {
			parser: tsparser,
			parserOptions: {
				project: "./tsconfig.json",
				tsconfigRootDir: import.meta.dirname,
			},
		},
		rules: {
			...obsidianmd.configs.recommended,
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
		files: ["tests/**/*.ts"],
		languageOptions: { parser: tsparser },
		rules: js.configs.recommended.rules,
	},
	{
		files: ["eval/**/*.ts"],
		languageOptions: {
			parser: tsparser,
			globals: { console: "readonly", process: "readonly" },
		},
		rules: js.configs.recommended.rules,
	},
];
