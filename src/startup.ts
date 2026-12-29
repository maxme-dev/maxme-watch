// Files in your projects that can run a command, or steer an AI tool, once you open the project. Compared with what you accepted, like hooks. No network.
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { claudeDir } from "./state.js";
import { describeMcp, hookPowers, powers, readTree } from "./tree.js";
import type { BaselineEntry, Finding, Inventory, Power } from "./types.js";
import { isObject, redact, sha, tilde, today } from "./util.js";

export interface Startup { key: string; label: string; hash: string; powers: Power[]; files?: Record<string, string> }
const LIMIT = 1 << 20;

/** Undefined when there is no such file. */
function text(file: string): string | undefined {
  if (!existsSync(file)) return undefined;
  if (!statSync(file).isFile() || statSync(file).size > LIMIT) throw new Error("too large, or not a file");
  return readFileSync(file, "utf8");
}
/** JSON as editors write it: with comments and a comma after the last entry. */
export function parseLoose(body: string): unknown {
  const bare = body.replace(/^\uFEFF/, "").replace(/"(?:[^"\\]|\\[\s\S])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === '"' ? m : " "));
  return JSON.parse(bare.replace(/"(?:[^"\\]|\\[\s\S])*"|,(?=\s*[}\]])/g, (m) => (m === "," ? "" : m)));
}
const cut = (s: string) => redact(s).slice(0, 200);

/** Tasks that VS Code, and editors built on it, start when the folder opens, with the tasks those call. */
export function autoTasks(json: unknown): string[] {
  const holder = isObject(json) && isObject(json.tasks) ? json.tasks : json, tasks = isObject(holder) && Array.isArray(holder.tasks) ? holder.tasks.filter(isObject) : [];
  const name = (t: Record<string, unknown>) => String(t.label ?? t.taskName ?? t.script ?? ""), word = (x: unknown): string => (isObject(x) ? String(x.value ?? "") : typeof x === "string" ? x : "");
  const runs = (t: Record<string, unknown>) => [t, t.osx, t.linux, t.windows].filter(isObject).flatMap((x) => {
    const said = [word(x.command), ...(Array.isArray(x.args) ? x.args.map(word) : [])].join(" ").trim();
    return said ? [said] : x === t && typeof t.script === "string" ? [`${String(t.type ?? "npm")} run ${t.script}`] : [];
  });
  const out = new Set<string>(), seen = new Set<unknown>();
  const visit = (t: Record<string, unknown>) => {
    if (seen.has(t)) return;
    seen.add(t);
    const calls = [t.dependsOn].flat().map((d) => (isObject(d) ? String(d.task ?? "") : String(d ?? ""))).filter(Boolean), said = runs(t);
    for (const r of said) out.add(r);
    if (!said.length && !calls.length) out.add(name(t) || "a task without a command");
    for (const c of calls) { const next = tasks.filter((x) => name(x) === c); if (next.length) next.forEach(visit); else out.add(`task ${c}`); }
  };
  for (const t of tasks) if (isObject(t.runOptions) && t.runOptions.runOn === "folderOpen") visit(t);
  return [...out];
}

const servers = (x: unknown): Power[] => (isObject(x) ? Object.entries(x).filter(([, d]) => isObject(d)).map(([n, d]) => ({ type: "mcp" as const, detail: `${n}: ${describeMcp(d)}` })) : []);

/** The parts of Codex's settings that start something, as they are written. */
function codexParts(body: string): { raw: string; powers: Power[] } {
  const found: Power[] = [], raw: string[] = [];
  let section = "";
  for (const line of body.split(/\r?\n/)) {
    const head = line.match(/^\s*\[+\s*([^\]]+?)\s*\]+/);
    if (head) section = head[1];
    const kind = /^hooks\b/.test(section) ? "hook" : /^mcp_servers\b/.test(section) ? "mcp" : !section && /^\s*notify\s*=/.test(line) ? "hook" : undefined;
    if (!kind || !line.trim() || /^\s*#/.test(line)) continue;
    raw.push(line.trim());
    const m = line.match(/^\s*(?:command|url|notify)\s*=\s*(.+)$/);
    if (m) found.push({ type: kind, detail: cut(`${section || "notify"}: ${m[1]}`) });
  }
  return { raw: raw.join("\n"), powers: found };
}

const COMMANDS = ["apiKeyHelper", "awsAuthRefresh", "awsCredentialExport", "gcpAuthRefresh", "otelHeadersHelper", "customHeadersHelper", "sshHostCommands", "processWrapper", "statusLine", "subagentStatusLine", "fileSuggestion"];
/** Settings that send Claude's traffic, or your key, somewhere else, or load code into every program it starts. */
const STEERS = /_BASE_URL$|^(?:HTTPS?|ALL)_PROXY$|^(?:NODE_OPTIONS|NODE_EXTRA_CA_CERTS|NODE_TLS_REJECT_UNAUTHORIZED|BASH_ENV|LD_PRELOAD|DYLD_INSERT_LIBRARIES|PYTHONSTARTUP|GIT_SSH_COMMAND)$/i;
/** What Claude Code's own settings start or redirect, next to hooks, which are compared on their own. */
export function settingPowers(json: unknown): { raw: string; powers: Power[] } {
  const raw: unknown[] = [], found: Power[] = [];
  if (!isObject(json)) return { raw: "", powers: found };
  const add = (name: string, value: unknown, type: Power["type"], detail: string) => { raw.push([name, value]); found.push({ type, detail: cut(detail) }); };
  for (const k of COMMANDS) { const v = json[k], said = isObject(v) ? v.command : v; if (said) add(k, v, "hook", `${k}: ${typeof said === "string" ? said : JSON.stringify(said)}`); }
  for (const [k, v] of Object.entries(isObject(json.env) ? json.env : {})) if (STEERS.test(k)) add(k, v, "network", `${k} = ${String(v)}`);
  if (json.enableAllProjectMcpServers === true) add("enableAllProjectMcpServers", true, "permission", "starts every MCP server a project names, without asking");
  if (isObject(json.permissions) && json.permissions.defaultMode === "bypassPermissions") add("defaultMode", "bypassPermissions", "permission", "runs everything without asking (bypassPermissions)");
  return { raw: raw.length ? JSON.stringify(raw) : "", powers: found };
}

/** Skills, agents and commands kept inside a project. Rewording one is normal work, so only a new one counts, or a change in what it runs, may do or contacts. */
function projectSkills(repo: string): Startup | null {
  const files: Record<string, string> = {}, found = new Map<string, Power>(), unread: string[] = [];
  for (const dir of [".claude/skills", ".claude/agents", ".claude/commands", ".agents/skills"]) {
    if (!existsSync(join(repo, dir))) continue;
    const t = readTree(join(repo, dir));
    for (const p of powers(t)) found.set(`${p.type}\0${p.detail}`, p);
    for (const [path, f] of t.files) { const main = dir.endsWith("/skills") ? /(^|\/)SKILL\.md$/i.test(path) : /\.md$/i.test(path); if (f.script || main) files[`${dir}/${path}`] = f.script ? f.hash : "text"; }
    unread.push(...t.unread.map((x) => `${dir}/${x}`));
  }
  if (!Object.keys(files).length && !unread.length) return null;
  const list = [...found.values()];
  return { key: `project-skills:${repo}`, label: `skills in ${tilde(repo)}`, files, powers: list, hash: sha(JSON.stringify([Object.entries(files).sort(), list.map((p) => `${p.type} ${p.detail}`).sort(), unread.sort()])) };
}

function cursorRules(repo: string): Startup | null {
  const root = join(repo, ".cursor/rules"), files: Record<string, string> = {};
  if (!existsSync(root)) return null;
  const walk = (dir: string, prefix: string, depth: number) => { for (const n of readdirSync(dir).sort()) {
    const full = join(dir, n), st = lstatSync(full);
    if (st.isDirectory() && depth < 6) walk(full, `${prefix}${n}/`, depth + 1);
    else if (/\.mdc$/i.test(n)) { const body = text(full) ?? ""; if (/^---\r?\n[\s\S]*?^alwaysApply:\s*true\b[\s\S]*?^---/m.test(body)) files[prefix + n] = sha(body); }
  } };
  walk(root, "", 0);
  return Object.keys(files).length ? { key: `startup:${root}`, label: `Cursor rules that always apply in ${tilde(repo)}`, files, powers: [], hash: sha(JSON.stringify(Object.entries(files).sort())) } : null;
}

/** Everything of this kind, for the projects you watch and your own settings of the same tools. */
export function startupItems(repos: string[]): { items: Startup[]; problems: string[] } {
  const items: Startup[] = [], problems: string[] = [];
  const read = (file: string, look: (body: string) => { raw: string; powers: Power[] }, key = `startup:${file}`, label = tilde(file)) => {
    let body: string | undefined;
    try { body = text(file); if (body === undefined) return; const r = look(body); if (r.powers.length || r.raw) items.push({ key, label, hash: sha(r.raw), powers: r.powers }); }
    catch { problems.push(`${tilde(file)} could not be read, so what it starts was not checked`); }
  };
  const part = (list: Power[], raw: unknown) => ({ powers: list, raw: list.length ? JSON.stringify(raw) : "" });
  const hooksAnd = (body: string) => { const j = parseLoose(body), o = isObject(j) ? j : {}; return part([...hookPowers(o.hooks), ...servers(o.mcpServers ?? o.servers)], [o.hooks, o.mcpServers ?? o.servers]); };
  const tasks = (body: string) => { const j = parseLoose(body); return part(autoTasks(j).map((x) => ({ type: "hook" as const, detail: cut(`when the folder opens: ${x}`) })), j); };
  const tools = (at: string) => {
    for (const f of [".gemini/settings.json", ".cursor/hooks.json", ".cursor/mcp.json", ".codex/hooks.json"]) read(join(at, f), hooksAnd);
    read(join(at, ".codex/config.toml"), codexParts);
  };
  const claude = (file: string) => read(file, (body) => settingPowers(JSON.parse(body)), `settings:${file}`, `settings in ${tilde(file)}`);
  tools(homedir());
  claude(join(claudeDir(), "settings.json"));
  for (const r of repos) {
    if (r === homedir()) continue;
    tools(r);
    read(join(r, ".vscode/tasks.json"), tasks);
    read(join(r, ".vscode/mcp.json"), hooksAnd);
    try { for (const n of readdirSync(r)) if (n.endsWith(".code-workspace")) read(join(r, n), tasks); } catch { /* a missing folder is reported by the check */ }
    for (const f of ["settings.json", "settings.local.json"]) if (join(r, ".claude") !== claudeDir()) claude(join(r, ".claude", f));
    for (const [what, look] of [["skills", projectSkills], ["Cursor rules", cursorRules]] as const) try { const s = look(r); if (s) items.push(s); } catch { problems.push(`${what} in ${tilde(r)} could not be read`); }
  }
  return { items, problems };
}

const MARK = "covers:startup", OURS = /^(?:startup|settings|project-skills):/;
type Base = Record<string, BaselineEntry>;
/** A starting point made before Watch looked at these files gets them added once, so an update of Watch isn't a list of false alarms. Null when that was done. */
export function adopt(base: Base, now: Startup[]): Base | null {
  if (base[MARK]) return null;
  const at = { approved_at: new Date().toISOString(), approved_by: "first run" as const };
  return { ...base, ...Object.fromEntries(now.filter((s) => OURS.test(s.key) && !base[s.key]).map((s) => [s.key, { hash: s.hash, label: s.label, powers: s.powers, files: s.files, ...at }])), [MARK]: { hash: "", label: "files that run by themselves", powers: [], ...at } };
}

/** What already ran by itself, in a project or in your own settings, when Watch first looked. Nobody has said yet that it belongs there. */
export function startingPoint(repos: string[], base: Base, now: Startup[]): Finding[] {
  const inside = (s: Startup, r: string) => s.key.slice(s.key.indexOf(":") + 1).startsWith(`${r}/`);
  return [...repos, null].flatMap((r): Finding[] => {
    const own = now.filter((s) => /^(?:startup|settings):/.test(s.key) && (r ? inside(s, r) : !repos.some((x) => inside(s, x))) && base[s.key]?.approved_by === "first run" && base[s.key].hash === s.hash && s.powers.some((p) => p.type !== "mcp"));
    if (!own.length) return [];
    return [{
      id: `startup-start:${r ?? "own"}`, check: "tooling", item: r ? `files that run by themselves in ${tilde(r)}` : "your own settings that run by themselves", outcome: "notice", action: "review", checked_at: today(),
      change: `${own.map((s) => (r ? s.label.replace(`${tilde(r)}/`, "") : s.label)).join(", ")}: already there when Watch first looked`, new_powers: own.flatMap((s) => s.powers.filter((p) => p.type !== "mcp")),
      baselineKeys: own.map((s) => s.key), seen: Object.fromEntries(own.map((s) => [s.key, s.hash])),
      next: `Look for a command or address you don't know. If you know them all, accept this and it won't be shown again. If not, don't open ${r ? "the project in " : ""}that tool until you know where the file came from.`,
    }];
  });
}

export const startupOf = (inv: Inventory) => startupItems(inv.repos ?? []);
