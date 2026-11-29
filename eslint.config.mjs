import js from "@eslint/js";
import tseslint from "typescript-eslint";
import obsidianmd from "eslint-plugin-obsidianmd";

const typeChecked = (files) =>
	tseslint.configs.recommendedTypeChecked.map((config) => ({ ...config, files }));

const parserOptions = { projectService: true, tsconfigRootDir: import.meta.dirname };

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

export default [
	{
		ignores: ["node_modules/**", "main.js", "esbuild.config.mjs", "eval/.out/**"],
	},
	{ linterOptions: { reportUnusedDisableDirectives: "error" } },
	...typeChecked(["src/**/*.ts", "tests/**/*.ts", "eval/**/*.ts"]),
	{
		files: ["src/**/*.ts"],
		plugins: { obsidianmd },
		languageOptions: { parser: tseslint.parser, parserOptions },
		rules: {
			...obsidianmd.configs.recommended,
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
		files: ["tests/**/*.ts"],
		languageOptions: { parser: tseslint.parser, parserOptions },
		rules: { ...js.configs.recommended.rules, ...typedRules, ...coreUnusedVars },
	},
	{
		files: ["eval/**/*.ts"],
		languageOptions: {
			parser: tseslint.parser,
			parserOptions,
			globals: { console: "readonly", process: "readonly", fetch: "readonly", global: "writable" },
		},
		rules: { ...js.configs.recommended.rules, ...typedRules, ...coreUnusedVars },
	},
];
