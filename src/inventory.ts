// Lists what Claude Code loads on this machine. Read-only, and no network.
import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { claudeDir, claudeJson } from "./state.js";
import type { Inventory, Marketplace, Plugin } from "./types.js";
import { isObject, readJson, tilde } from "./util.js";

const list = (dir: string) => { try { return readdirSync(dir).filter((n) => !n.startsWith(".")); } catch { return []; } };
// On by default for Anthropic's own marketplaces except these two, and for ones added from claude.ai:
// https://code.claude.com/docs/en/plugins/install#keep-plugins-updated
const OFFICIAL_OFF = new Set(["knowledge-work-plugins", "first-party-plugins"]);

export function inventory(repos: string[]): Inventory {
  const inv: Inventory = { plugins: [], marketplaces: [], skills: [], mcp: [], hookFiles: [], problems: [], repos };
  const dir = claudeDir(), pluginDir = process.env.CLAUDE_CODE_PLUGIN_CACHE_DIR || join(dir, "plugins");
  const read = (file: string) => {
    try { const x = readJson(file); return isObject(x) ? x : undefined; } catch { inv.problems.push(`${tilde(file)} could not be read, so what it holds was not checked`); return undefined; }
  };

  const settingsFiles = [...new Set([join(dir, "settings.json"), ...repos.flatMap((r) => [join(r, ".claude/settings.json"), join(r, ".claude/settings.local.json")])])];
  const settings = settingsFiles.map((file) => ({ file, json: read(file) }));
  for (const { file, json } of settings) if (json && isObject(json.hooks) && Object.keys(json.hooks).length) inv.hookFiles.push({ file, hooks: json.hooks });

  const installed = read(join(pluginDir, "installed_plugins.json"));
  for (const [id, entries] of Object.entries(isObject(installed?.plugins) ? installed.plugins : {})) {
    const at = id.lastIndexOf("@");
    const plugin: Plugin = { id, name: id.slice(0, at), marketplace: id.slice(at + 1), installs: [] };
    for (const e of [entries].flat()) if (isObject(e) && typeof e.installPath === "string") {
      plugin.installs.push({ scope: String(e.scope ?? "user"), version: String(e.version ?? "unknown"), path: e.installPath, projectPath: typeof e.projectPath === "string" ? e.projectPath : undefined });
    }
    if (at > 0 && plugin.installs.length) inv.plugins.push(plugin);
  }
  // Plugins that arrive from claude.ai have no install record; their folders are looked for directly.
  const synced = join(dir, "plugins/synced");
  const find = (d: string, depth: number): string[] => (existsSync(join(d, ".claude-plugin/plugin.json")) ? [d] : depth ? list(d).flatMap((n) => find(join(d, n), depth - 1)) : []);
  if (existsSync(synced)) for (const path of find(synced, 3)) {
    let manifest: Record<string, unknown> | undefined;
    try { manifest = readJson(join(path, ".claude-plugin/plugin.json")); } catch { /* the name falls back to the folder */ }
    const name = String(manifest?.name ?? path.split("/").pop());
    inv.plugins.push({ id: `${name}@synced`, name, marketplace: "synced", installs: [{ scope: "user", version: String(manifest?.version ?? "unknown"), path }] });
  }

  const noUpdates = ["DISABLE_UPDATES", "DISABLE_AUTOUPDATER", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"].find((k) => process.env[k] && process.env[k] !== "0");
  const userEnv = isObject(settings[0]?.json?.env) ? settings[0].json.env : {};
  const envOff = noUpdates ?? ["DISABLE_UPDATES", "DISABLE_AUTOUPDATER", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"].find((k) => userEnv[k] && userEnv[k] !== "0");
  const forced = process.env.FORCE_AUTOUPDATE_PLUGINS ?? userEnv.FORCE_AUTOUPDATE_PLUGINS;
  for (const [name, m] of Object.entries(read(join(pluginDir, "known_marketplaces.json")) ?? {})) {
    if (!isObject(m) || !isObject(m.source)) continue;
    const declared = settings.map((s) => (isObject(s.json?.extraKnownMarketplaces) ? s.json.extraKnownMarketplaces[name] : undefined)).filter(isObject).map((x) => x.autoUpdate).find((x) => typeof x === "boolean");
    const set = declared ?? (typeof m.autoUpdate === "boolean" ? m.autoUpdate : undefined);
    const official = m.source.source === "github" && String(m.source.repo).toLowerCase().startsWith("anthropics/") && !OFFICIAL_OFF.has(name);
    const on = envOff && forced !== "1" ? false : ((set as boolean | undefined) ?? (official || name.startsWith("claudeai-")));
    const entry: Marketplace = { name, source: m.source, autoUpdate: on, autoUpdateFrom: envOff && forced !== "1" ? envOff : set === undefined ? "Claude Code's default" : "your setting", location: typeof m.installLocation === "string" ? m.installLocation : undefined };
    inv.marketplaces.push(entry);
  }

  for (const name of list(join(dir, "skills"))) {
    const path = join(dir, "skills", name);
    try { if (existsSync(join(realpathSync(path), "SKILL.md"))) inv.skills.push({ name, path }); } catch { if (lstatSync(path).isSymbolicLink()) inv.skills.push({ name, path, broken: true }); }
  }

  const servers = (source: string, x: unknown) => { if (isObject(x)) for (const [name, def] of Object.entries(x)) if (isObject(def)) inv.mcp.push({ name, source, def }); };
  const main = read(claudeJson());
  servers(tilde(claudeJson()), main?.mcpServers);
  if (isObject(main?.projects)) for (const [path, p] of Object.entries(main.projects)) if (isObject(p) && existsSync(path)) servers(`${tilde(claudeJson())} for ${tilde(path)}`, p.mcpServers);
  for (const r of repos) servers(tilde(join(r, ".mcp.json")), read(join(r, ".mcp.json"))?.mcpServers);
  for (const p of inv.plugins) for (const path of new Set(p.installs.map((i) => i.path))) {
    const own = read(join(path, ".mcp.json"));
    if (own) servers(`plugin ${p.id}`, own.mcpServers ?? own);
    const inline = read(join(path, ".claude-plugin/plugin.json"))?.mcpServers;
    if (isObject(inline)) servers(`plugin ${p.id}`, inline);
  }
  const seen = new Set<string>();
  inv.mcp = inv.mcp.filter((m) => { const k = `${m.source}\0${m.name}\0${JSON.stringify(m.def)}`; return !seen.has(k) && seen.add(k); });
  return inv;
}

/** Plugins as this session would load them, for a given folder. */
export const appliesTo = (projectPath: string | undefined, cwd: string) => !projectPath || resolve(cwd) === resolve(projectPath) || resolve(cwd).startsWith(resolve(projectPath) + "/");
