// Usage: node scripts/live/drive.mjs [inbox-path] [timeoutSec]
// Runs the command on one note over CDP, then prints notices and the KB rows holding its URL.
// Needs Obsidian started with --user-data-dir=<repo>/tmp/obsidian-data --remote-debugging-port=<CDP_PORT>.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const [file = "Inbox/02-github-repo.md", timeoutSec = "240"] = process.argv.slice(2);
const PORT = process.env.CDP_PORT ?? "9222";
const COMMAND_ID = "linkvault:process-link-to-kb";
const PLUGIN_ID = "linkvault";
const KB_PREFIX = "Knowledge Base/";
const REPO_TMP = resolve(fileURLToPath(new URL("../../tmp", import.meta.url)));
const OWNER_JSON = process.env.OWNER_JSON ?? join(homedir(), "Library/Application Support/obsidian/obsidian.json");
const DONE = /->|nothing written|left in|failed|No active|not in the|no KB/i;

const ownerSha1 = () => (existsSync(OWNER_JSON) ? createHash("sha1").update(readFileSync(OWNER_JSON)).digest("hex") : "absent");
const shaBefore = ownerSha1();

const targets = await (await fetch(`http://localhost:${PORT}/json`)).json();
const page = targets.find((t) => t.type === "page");
if (!page) throw new Error(`no page target on port ${PORT}`);
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
ws.onmessage = (m) => {
	const d = JSON.parse(m.data);
	pending.get(d.id)?.(d);
};
const evalJs = (expression) =>
	new Promise((res) => {
		pending.set(++id, res);
		ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
	}).then((d) => {
		if (d.result.exceptionDetails) throw new Error(JSON.stringify(d.result.exceptionDetails.exception?.description));
		return d.result.result.value;
	});

// Refuse to drive any vault outside the repo's tmp/.
const vaultPath = realpathSync(await evalJs("app.vault.adapter.basePath"));
if (!vaultPath.startsWith(realpathSync(REPO_TMP) + sep)) {
	ws.close();
	console.error(`refused: open vault ${vaultPath} is outside ${REPO_TMP}`);
	process.exit(2);
}

await evalJs(`(async()=>{
  if(!app.plugins.isEnabled())await app.plugins.setEnable(true);
  if(!app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}])await app.plugins.enablePlugin(${JSON.stringify(PLUGIN_ID)});
  if(!app.commands.commands[${JSON.stringify(COMMAND_ID)}])throw new Error('linkvault command not registered');
  window.__lvNotices=[];
  new MutationObserver(()=>document.querySelectorAll('.notice').forEach(n=>{const t=n.textContent;if(!window.__lvNotices.includes(t))window.__lvNotices.push(t)})).observe(document.body,{childList:true,subtree:true});
  await app.workspace.openLinkText(${JSON.stringify(file)},'',false);
  return app.commands.executeCommandById(${JSON.stringify(COMMAND_ID)});
})()`);

const end = Date.now() + Number(timeoutSec) * 1000;
let notices = [];
while (Date.now() < end) {
	await new Promise((r) => setTimeout(r, 1000));
	notices = await evalJs("window.__lvNotices");
	if (notices.some((n) => DONE.test(n))) break;
}
const result = await evalJs(`(async()=>{
  const f=app.vault.getAbstractFileByPath(${JSON.stringify(file)});
  const url=f?app.metadataCache.getFileCache(f)?.frontmatter?.url:null;
  const kb=app.vault.getMarkdownFiles().filter(x=>x.path.startsWith(${JSON.stringify(KB_PREFIX)}));
  const hits=[];
  for(const k of kb){
    const rows=(await app.vault.read(k)).split('\\n').filter(l=>url&&l.includes(url));
    if(rows.length)hits.push({file:k.path,rows});
  }
  return {url,hits,kbFiles:kb.map(x=>x.path)};
})()`);
ws.close();
console.log(JSON.stringify({ file, notices, ...result, ownerObsidianJsonSha1: { before: shaBefore, after: ownerSha1() } }, null, 2));
process.exit(notices.some((n) => DONE.test(n)) ? 0 : 1);
