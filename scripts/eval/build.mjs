import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const outfile = `${root}scripts/eval/.out/run.mjs`;

await build({
	entryPoints: [`${root}scripts/eval/run.ts`],
	outfile,
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node20",
	alias: { obsidian: `${root}tests/obsidian.stub.ts` },
	logLevel: "warning",
});

const { status } = spawnSync(process.execPath, [outfile, ...process.argv.slice(2)], {
	stdio: "inherit",
});
process.exit(status ?? 1);
