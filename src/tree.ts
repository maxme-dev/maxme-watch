// Reads a plugin or skill folder: what is in it, and what it lets Claude or itself do.
import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, extname, join, sep } from "node:path";
import type { Power } from "./types.js";
import { isObject, redact, sha } from "./util.js";

const SKIP = new Set([".git", "node_modules", ".in_use", ".orphaned_at", ".DS_Store", "__pycache__"]);
const SCRIPT = new Set([".js", ".mjs", ".cjs", ".ts", ".mts", ".py", ".sh", ".bash", ".zsh", ".fish", ".ps1", ".bat", ".cmd", ".rb", ".pl", ".php", ".lua", ".exe", ".dll", ".so", ".dylib", ".jar", ".wasm"]);
const MAX_READ = 5 * 1024 * 1024;

export interface TreeFile { hash: string; text: string; script: boolean }
export interface Tree { files: Map<string, TreeFile>; hash: string; unread: string[]; packages?: boolean }

export function readTree(root: string): Tree {
  const files = new Map<string, TreeFile>(), unread: string[] = [];
  const top = realpathSync(root);
  let packages = false;
  const walk = (dir: string, prefix: string, depth: number) => {
    for (const name of readdirSync(dir).sort()) {
      if (name === "node_modules") packages = true;
      if (SKIP.has(name)) continue;
      const full = join(dir, name), rel = prefix + name;
      let st = lstatSync(full);
      if (st.isSymbolicLink()) {
        // A link is followed only inside the folder, so it can't pull in other files from the machine.
        try {
          const to = realpathSync(full);
          if (!to.startsWith(top + sep) || depth > 20) { unread.push(rel); continue; }
          st = statSync(full);
        } catch { unread.push(rel); continue; }
      }
      if (st.isDirectory()) walk(full, rel + "/", depth + 1);
      else if (st.isFile()) {
        const body = readFileSync(full), binary = body.subarray(0, 8000).includes(0);
        const same = binary ? body : Buffer.from(body.toString("latin1").replaceAll("\r\n", "\n"), "latin1");
        files.set(rel, {
          hash: sha(same),
          text: binary || body.length > MAX_READ ? "" : body.toString("utf8"),
          script: SCRIPT.has(extname(name).toLowerCase()) || Boolean(st.mode & 0o111) || body.subarray(0, 2).toString() === "#!",
        });
      }
    }
  };
  walk(top, "", 0);
  return { files, unread, packages, hash: sha([...files].map(([p, f]) => `${p}\0${f.hash}`).join("\n")) };
}

export function hookPowers(hooks: unknown): Power[] {
  const out: Power[] = [];
  if (!isObject(hooks)) return out;
  for (const [event, groups] of Object.entries(hooks)) for (const g of [groups].flat()) {
    if (!isObject(g)) continue;
    for (const h of Array.isArray(g.hooks) ? g.hooks : [g]) if (isObject(h)) {
      const what = h.command ?? h.url ?? h.prompt ?? h.tool ?? h.type;
      if (what) out.push({ type: "hook", detail: redact(`${event}: ${String(what)}`).slice(0, 200) });
    }
  }
  return out;
}

/** What a server runs or where it connects, without its secrets. */
export function describeMcp(def: unknown): string {
  if (!isObject(def)) return "unreadable";
  if (typeof def.url === "string") { try { const u = new URL(def.url); return u.origin + u.pathname; } catch { return "address with variables"; } }
  return redact([def.command, ...(Array.isArray(def.args) ? def.args : [])].filter((x) => typeof x === "string").join(" ")).slice(0, 200);
}

function mcpPowers(servers: unknown): Power[] {
  return isObject(servers) ? Object.entries(servers).filter(([, d]) => isObject(d) && ("command" in d || "url" in d)).map(([n, d]) => ({ type: "mcp" as const, detail: `${n}: ${describeMcp(d)}` })) : [];
}

function listField(front: string, field: string): string[] {
  const m = front.match(new RegExp(`^${field}:[ \\t]*(.*(?:\\r?\\n[ \\t]+.*|\\r?\\n-[ \\t]+.*)*)`, "m"));
  if (!m) return [];
  const out: string[] = [];
  let cur = "", depth = 0;
  for (const c of m[1].replace(/^\s*\[|\]\s*$/g, "").replace(/\r?\n\s*-\s+/g, ",").replace(/\r?\n\s*/g, " ")) {
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (!depth && /[,\s]/.test(c)) { if (cur) out.push(cur); cur = ""; } else cur += c;
  }
  if (cur) out.push(cur);
  return out.map((x) => x.replace(/^["']|["']$/g, "")).filter(Boolean);
}

/** Everything in a folder that adds reach: hooks, MCP servers, pre-approved tools, scripts and network addresses. */
export function powers(tree: Tree): Power[] {
  const out = new Map<string, Power>();
  const add = (p: Power) => out.set(`${p.type}\0${p.detail}`, p);
  for (const [path, f] of tree.files) {
    const name = basename(path).toLowerCase(), ext = extname(name);
    if (f.script) add({ type: "script", detail: path });
    if (ext === ".json" && /(^|\/)(hooks\/[^/]+|hooks|plugin|settings(\.local)?|\.?mcp)\.json$/i.test(path)) {
      let json: unknown;
      try { json = JSON.parse(f.text); } catch { json = undefined; }
      if (isObject(json)) {
        hookPowers(json.hooks ?? (/(^|\/)hooks/i.test(path) ? json : undefined)).forEach(add);
        mcpPowers(json.mcpServers ?? (/mcp\.json$/i.test(path) ? json : undefined)).forEach(add);
        if (isObject(json.permissions) && Array.isArray(json.permissions.allow)) for (const r of json.permissions.allow) add({ type: "permission", detail: String(r).slice(0, 200) });
      }
    }
    if (ext === ".md") {
      const front = f.text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";
      for (const t of listField(front, "allowed-tools")) add({ type: "permission", detail: `${path}: ${t}`.slice(0, 200) });
      const mode = front.match(/^permissionMode:\s*(\S+)/m)?.[1];
      if (mode) add({ type: "permission", detail: `${path}: permissionMode ${mode}` });
      if (/^hooks:/m.test(front)) for (const m of front.matchAll(/^\s+-?\s*command:\s*(.+)$/gm)) add({ type: "hook", detail: redact(`${path}: ${m[1]}`).slice(0, 200) });
      // Dynamic commands run before Claude sees the skill.
      for (const m of f.text.matchAll(/(?:^|\s)!`([^`\n]+)`/g)) add({ type: "hook", detail: redact(`${path} runs: ${m[1]}`).slice(0, 200) });
    }
    if (f.script || [".json", ".yaml", ".yml", ".toml"].includes(ext) || /^skill\.md$/i.test(name)) {
      for (const m of f.text.matchAll(/https?:\/\/((?:[a-z0-9-]+\.)+[a-z]{2,}|\d{1,3}(?:\.\d{1,3}){3})(?![\w.-]*\.(?:json|md)\b)/gi)) add({ type: "network", detail: m[1].toLowerCase() });
    }
  }
  return [...out.values()];
}

export const addedPowers = (before: Power[], after: Power[]) => { const had = new Set(before.map((p) => `${p.type}\0${p.detail}`)); return after.filter((p) => !had.has(`${p.type}\0${p.detail}`)); };
export const fileHashes = (t: Tree) => Object.fromEntries([...t.files].map(([p, f]) => [p, f.hash]));
export function changedFiles(before: Record<string, string>, after: Record<string, string>): string[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((p) => before[p] !== after[p]).sort().map((p) => (!(p in before) ? `+ ${p}` : !(p in after) ? `- ${p}` : `~ ${p}`));
}
