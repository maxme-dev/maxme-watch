// Check 1: plugins, skills, MCP servers and hooks.
import { existsSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import { behaviours, gained, tally } from "./behaviour.js";
import { checkout, inside, npmInfo, pypiInfo, repoUrl, type Checkout, type PackageInfo, type Result } from "./net.js";
import type { Config } from "./state.js";
import { isPrivate } from "./state.js";
import { startupOf } from "./startup.js";
import { addedPowers, changedFiles, describeMcp, fileHashes, hookPowers, powers, readTree, type Tree } from "./tree.js";
import type { BaselineEntry, Does, Finding, Inventory, Plugin } from "./types.js";
import { daysSince, isObject, mapLimit, quote, readJson, sha, tilde, today } from "./util.js";
import { compare, isStable, newest } from "./versions.js";

export interface Snapshot extends Omit<BaselineEntry, "approved_at" | "approved_by" | "does"> { key: string; does?: () => Does[] }

/** Everything that can change without you: what it is now, to compare with what you last accepted. No network. */
export function snapshot(inv: Inventory): { items: Snapshot[]; problems: string[] } {
  const items: Snapshot[] = [], problems: string[] = [];
  const folder = (key: string, label: string, path: string, version?: string) => {
    try {
      const t = readTree(path);
      let read: Does[] | undefined; // reading every script takes a moment, so only when something changed
      items.push({ does: () => (read ??= behaviours(t)), key, label, version, hash: t.hash, powers: powers(t), files: fileHashes(t) });
    } catch { problems.push(`${label}: its files could not be read`); }
  };
  for (const p of inv.plugins) for (const i of p.installs) {
    if (!existsSync(i.path)) continue; // reported as broken by the check
    folder(`plugin:${p.id}:${i.scope}${i.projectPath ? `:${i.projectPath}` : ""}`, `plugin ${p.id}${p.installs.length > 1 ? ` (${i.scope}${i.projectPath ? `, ${tilde(i.projectPath)}` : ""})` : ""}`, i.path, i.version);
  }
  for (const s of inv.skills) if (!s.broken) folder(`skill:${s.path}`, `skill ${s.name}`, s.path);
  for (const m of inv.mcp) if (!m.source.startsWith("plugin ")) items.push({ key: `mcp:${m.source}:${m.name}`, label: `MCP server ${m.name} (${m.source})`, hash: sha(JSON.stringify(m.def)), powers: [{ type: "mcp", detail: `${m.name}: ${describeMcp(m.def)}` }] });
  for (const h of inv.hookFiles) items.push({ key: `hooks:${h.file}`, label: `hooks in ${tilde(h.file)}`, hash: sha(JSON.stringify(h.hooks)), powers: hookPowers(h.hooks) });
  const startup = startupOf(inv);
  items.push(...startup.items); problems.push(...startup.problems);
  return { items, problems };
}

/** What differs from what you accepted. An item that is new since the first run counts too. */
export function changedSince(base: Record<string, BaselineEntry>, now: Snapshot[]): Finding[] {
  const groups = new Map<string, Finding>();
  for (const s of now) {
    const was = base[s.key];
    if (was?.hash === s.hash) continue;
    const version = was?.version && s.version && was.version !== s.version ? ` from ${quote(was.version, 40)} to ${quote(s.version, 40)}` : "";
    const now = s.does?.() ?? [], touched = (file: string) => !was?.files || was.files[file] !== s.files?.[file];
    const does = was?.does ? gained(was.does, now, touched) : gained({}, now, touched);
    const f: Finding = {
      id: `changed:${s.key}`, check: "tooling", item: s.label, outcome: "changed", action: "review", checked_at: today(),
      change: was ? `Changed${version} since you accepted it` : "New since you last accepted your setup",
      installed: s.version, new_powers: addedPowers(was?.powers ?? [], s.powers), changed_files: was?.files && s.files ? changedFiles(was.files, s.files) : [], new_behaviour: does, behaviour_whole: Boolean(was && !was.does) || undefined,
      baselineKeys: [s.key], seen: { [s.key]: s.hash }, next: s.key.startsWith("tools:") ? "Claude reads these tool descriptions, so a changed one can change what it does. If you expected this, accept it. If not, turn the server off until you know why." : "If you expected this, accept it. If not, look at the files before you use it again.",
    };
    // The same plugin at the same content in several scopes is one finding.
    const g = s.key.startsWith("plugin:") ? `${s.key.split(":")[1]}\0${s.hash}\0${was?.hash ?? ""}` : s.key, same = groups.get(g);
    if (same) { same.baselineKeys!.push(s.key); same.seen![s.key] = s.hash; } else groups.set(g, f);
  }
  return [...groups.values()];
}

interface Available { tree: Tree; version: string; date?: string; url?: string }

const webUrl = (url: string) => url.replace(/^git@([^:]+):/, "https://$1/").replace(/^ssh:\/\/(?:[^@/]+@)?/, "https://").replace(/\.git$/, "");

async function listed(plugins: Plugin[], market: Inventory["marketplaces"][number]): Promise<Map<string, Result<Available> | "delisted">> {
  const out = new Map<string, Result<Available> | "delisted">();
  const fail = (error: string) => { for (const p of plugins) out.set(p.id, { ok: false, error }); return out; };
  const src = market.source, kind = String(src.source);
  let root: string, co: Checkout | undefined, base: string | undefined;
  if (kind === "directory" || kind === "file") {
    const path = String(src.path ?? market.location ?? "");
    root = kind === "file" ? join(path, "../..") : path;
    if (!isAbsolute(path) || !existsSync(root)) return fail("its marketplace folder is missing");
  } else if (kind === "github" || kind === "git") {
    base = kind === "github" ? repoUrl(String(src.repo)) : String(src.url);
    const ref = typeof src.ref === "string" ? src.ref : undefined;
    const first = await checkout(base, ref, [".claude-plugin", ...plugins.map((p) => `plugins/${p.name}`)], true);
    if (!first.ok) return fail(first.error);
    co = first.value; root = co.dir;
  } else return fail(`Watch can't read a "${quote(kind, 30)}" marketplace yet`);

  let catalog: unknown;
  try { catalog = readJson(join(root, ".claude-plugin/marketplace.json")); } catch { /* handled below */ }
  if (!isObject(catalog) || !Array.isArray(catalog.plugins)) return fail("its marketplace list could not be read");
  const entries = catalog.plugins.filter(isObject);
  const prefix = isObject(catalog.metadata) && typeof catalog.metadata.pluginRoot === "string" ? catalog.metadata.pluginRoot : "";
  // Plugins kept elsewhere in the same repo need those folders too.
  const local = new Map<string, string>();
  for (const p of plugins) { const e = entries.find((x) => x.name === p.name); if (typeof e?.source === "string") local.set(p.id, e.source.startsWith("./") || !prefix ? e.source : join(prefix, e.source)); }
  if (co && [...local.values()].some((s) => !inside(root, s))) {
    const again = await checkout(base!, typeof src.ref === "string" ? src.ref : undefined, [".claude-plugin", ...local.values()], true);
    if (!again.ok) return fail(again.error);
    co = again.value; root = co.dir;
  }

  await mapLimit(plugins, 4, async (p) => {
    const e = entries.find((x) => x.name === p.name);
    if (!e) return void out.set(p.id, "delisted");
    const set = (error: string) => void out.set(p.id, { ok: false, error });
    let dir: string | null, date: string | undefined, commit = co?.commit, url = base ? webUrl(base) : undefined;
    if (local.has(p.id)) {
      const path = local.get(p.id)!;
      dir = inside(root, path);
      date = await co?.dateOf(path.replace(/^\.\//, ""));
      if (url && commit) url += `/tree/${commit}/${path.replace(/^\.?\//, "")}`;
    } else if (isObject(e.source)) {
      const s = e.source, k = String(s.source);
      const from = k === "github" ? repoUrl(String(s.repo)) : k === "url" || k === "git-subdir" ? String(s.url) : null;
      if (!from) return set(`its source type "${quote(k, 30)}" can't be compared yet`);
      const full = /^[\w.-]+\/[\w.-]+$/.test(from) ? repoUrl(from) : from;
      const path = typeof s.path === "string" ? s.path : "";
      const got = await checkout(full, String(s.sha ?? s.ref ?? "") || undefined, path ? [path] : ["."], false);
      if (!got.ok) return set(got.error);
      dir = inside(got.value.dir, path || "."); commit = got.value.commit; date = await got.value.dateOf(".");
      url = `${webUrl(full)}/tree/${commit}${path ? `/${path.replace(/^\.?\//, "")}` : ""}`;
    } else return set("its marketplace entry has no source");
    if (!dir) return set("its folder is missing from the marketplace");
    let manifest: unknown;
    try { manifest = readJson(join(dir, ".claude-plugin/plugin.json")); } catch { return set("its manifest can't be read"); }
    const version = String((isObject(manifest) ? manifest.version : undefined) ?? e.version ?? commit?.slice(0, 12) ?? "unknown");
    try { out.set(p.id, { ok: true, value: { tree: readTree(dir), version, date, url } }); } catch { set("its files could not be read"); }
  });
  return out;
}

const unknown = (id: string, item: string, why: string): Finding => ({ id: `unknown:${id}`, check: "tooling", item, change: `Not checked: ${why}`, outcome: "unknown", action: "review", checked_at: today() });

export async function checkPlugins(inv: Inventory, cfg: Config): Promise<Finding[]> {
  const out: Finding[] = [];
  for (const m of inv.marketplaces) {
    const from = inv.plugins.filter((p) => p.marketplace === m.name);
    if (m.autoUpdate && from.length) out.push({
      id: `autoupdate:${m.name}`, check: "tooling", item: `marketplace ${m.name}`, outcome: "notice", action: "review", checked_at: today(), confidence: "high",
      change: `Updates its plugins by itself (${m.autoUpdateFrom}), so Watch can only tell you afterwards: ${from.map((p) => p.name).join(", ")}`,
      next: `To approve updates first, turn auto-update off: /plugin, Marketplaces, ${m.name}.`, source_url: "https://code.claude.com/docs/en/plugins/install#keep-plugins-updated",
    });
  }
  const byMarket = new Map<string, Plugin[]>();
  for (const p of inv.plugins) {
    const missing = p.installs.filter((i) => !existsSync(i.path));
    if (missing.length) out.push({ id: `broken:plugin:${p.id}`, check: "tooling", item: `plugin ${p.id}`, change: `Its files are missing (${missing.map((i) => i.scope).join(", ")})`, outcome: "broken", action: "review", checked_at: today(), next: `Reinstall it, or remove it with: claude plugin uninstall ${p.id}` });
    if (p.marketplace !== "synced" && missing.length < p.installs.length) byMarket.set(p.marketplace, [...(byMarket.get(p.marketplace) ?? []), p]);
  }
  await mapLimit([...byMarket], 3, async ([name, plugins]) => {
    const market = inv.marketplaces.find((m) => m.name === name);
    if (!market) { for (const p of plugins) out.push(unknown(`plugin:${p.id}`, `plugin ${p.id}`, "its marketplace is no longer set up here")); return; }
    const found = await listed(plugins, market);
    for (const p of plugins) {
      const a = found.get(p.id)!, item = `plugin ${p.id}`;
      if (a === "delisted") { out.push({ id: `delisted:${p.id}`, check: "tooling", item, change: `No longer listed in ${name}`, outcome: "broken", action: "remove", checked_at: today(), next: "It won't get updates. Find out why before you keep using it." }); continue; }
      if (!a.ok) { out.push(unknown(`plugin:${p.id}`, item, a.error)); continue; }
      const next = a.value, old: { install: Plugin["installs"][number]; tree: Tree }[] = [];
      for (const install of p.installs) if (existsSync(install.path)) { try { old.push({ install, tree: readTree(install.path) }); } catch { out.push(unknown(`plugin:${p.id}:${install.scope}`, item, "its installed files could not be read")); } }
      // Claude Code goes by the version, so a content change under the same version never arrives.
      const behind = old.filter((o) => o.tree.hash !== next.tree.hash && o.install.version !== next.version);
      if (!behind.length) continue;
      const powersGained = addedPowers(behind.flatMap((b) => powers(b.tree)).filter((x, _, all) => behind.length === 1 || all.filter((y) => y.type === x.type && y.detail === x.detail).length === behind.length), powers(next.tree));
      const before = behind.map((b) => tally(behaviours(b.tree))), had = Object.fromEntries(Object.keys(before[0]).filter((k) => before.every((b) => k in b)).map((k) => [k, Math.min(...before.map((b) => b[k]))]));
      const does = gained(had, behaviours(next.tree), (file) => behind.some((b) => b.tree.files.get(file)?.hash !== next.tree.files.get(file)?.hash));
      const young = next.date ? daysSince(next.date) < cfg.waitDays : false;
      out.push({
        id: `update:plugin:${p.id}`, check: "tooling", item, outcome: young ? "wait" : "update", action: young ? "wait" : "update", checked_at: today(), confidence: "high",
        change: "A newer version is available", installed: [...new Set(behind.map((b) => b.install.version))].join(", "), available: next.version, released_at: next.date?.slice(0, 10), source_url: next.url,
        scopes: behind.map((b) => b.install.scope + (b.install.projectPath ? ` ${tilde(b.install.projectPath)}` : "")), new_powers: powersGained, new_behaviour: does,
        changed_files: changedFiles(fileHashes(behind[0].tree), fileHashes(next.tree)),
        plugin: { id: p.id, hash: next.tree.hash, installs: behind.map((b) => ({ scope: b.install.scope, projectPath: b.install.projectPath })) },
        next: next.tree.unread.length ? `${next.tree.unread.length} linked files could not be compared; open the source first.` : !next.date ? "Its release date is unknown, so the waiting period was not checked." : undefined,
      });
    }
  });
  return out;
}

export interface Launch { registry: "npm" | "PyPI"; name: string; version?: string }
/** The package an MCP server starts, seen through `env` and `cmd /c`. */
export function launched(def: Record<string, unknown>): Launch | null {
  let argv = [def.command, ...(Array.isArray(def.args) ? def.args : [])].flat().filter((x): x is string => typeof x === "string");
  const name = () => basename((argv[0] ?? "").replace(/\\/g, "/")).replace(/\.(cmd|exe)$/i, "");
  if (name() === "env") { argv = argv.slice(1); while (argv[0] && /^(-\w+|\w+=)/.test(argv[0])) argv = argv.slice(1); }
  if (name() === "cmd" && /^\/c$/i.test(argv[1] ?? "")) argv = argv.slice(2);
  const cmd = name();
  let rest = argv.slice(1), registry: Launch["registry"];
  if (["npx", "bunx", "pnpx"].includes(cmd)) registry = "npm";
  else if ((cmd === "pnpm" || cmd === "yarn") && rest[0] === "dlx") { registry = "npm"; rest = rest.slice(1); }
  else if (cmd === "npm" && ["exec", "x"].includes(rest[0])) { registry = "npm"; rest = rest.slice(1); }
  else if (cmd === "uvx") registry = "PyPI";
  else if (cmd === "uv" && rest[0] === "tool" && rest[1] === "run") { registry = "PyPI"; rest = rest.slice(2); }
  else if (cmd === "pipx" && rest[0] === "run") { registry = "PyPI"; rest = rest.slice(1); }
  else return null;
  const named = rest.findIndex((a) => ["-p", "--package", "--from", "--spec"].includes(a.split("=")[0]));
  const withValue = new Set(["--python", "--with", "--index-url", "--index", "--registry", "-c", "--call"]);
  let spec: string | undefined;
  if (named > -1) spec = rest[named].includes("=") ? rest[named].slice(rest[named].indexOf("=") + 1) : rest[named + 1];
  else for (let i = 0; i < rest.length; i++) { if (withValue.has(rest[i])) i++; else if (!rest[i].startsWith("-")) { spec = rest[i]; break; } }
  const m = registry === "npm" ? spec?.match(/^((?:@[\w.~-]+\/)?[\w.~-]+)(?:@(.+))?$/) : spec?.match(/^([\w.-]+)(?:\[[\w,.-]*\])?(?:(?:==|@)(.+))?$/);
  return m ? { registry, name: m[1], version: m[2] } : null;
}

/** The newest stable version, and the newest that has been out long enough. */
export function pickVersions(info: PackageInfo, waitDays: number): { latest?: string; settled?: string; date?: string } {
  const good = info.versions.filter((v) => isStable(v.version) && !v.deprecated);
  const capped = info.latest && isStable(info.latest) ? good.filter((v) => (compare(v.version, info.latest!) ?? 1) <= 0) : good;
  const latest = newest(capped.map((v) => v.version));
  return { latest, date: capped.find((v) => v.version === latest)?.date, settled: newest(capped.filter((v) => v.date && daysSince(v.date) >= waitDays).map((v) => v.version)) };
}

export async function checkMcp(inv: Inventory, cfg: Config, look = { npm: npmInfo, pypi: pypiInfo }): Promise<Finding[]> {
  const out: Finding[] = [];
  const base = (m: Inventory["mcp"][number]) => ({ check: "tooling" as const, item: `MCP server ${m.name} (${m.source})`, checked_at: today(), scopes: [m.source] });
  await mapLimit(inv.mcp, 5, async (m) => {
    const id = `mcp:${m.source}:${m.name}`;
    if (typeof m.def.url === "string") {
      if (m.def.type === "sse") out.push({ ...base(m), id: `sse:${id}`, change: "Uses the older SSE connection type, which MCP replaced with streamable HTTP", outcome: "notice", action: "replace", next: "Ask the provider for their HTTP address." });
      return; // its tools are checked in remote.ts
    }
    const l = launched(m.def);
    if (!l) return;
    if (isPrivate(l.name, cfg.private)) return void out.push(unknown(id, base(m).item, "its package is on your private list"));
    const r = await (l.registry === "npm" ? look.npm(l.name) : look.pypi(l.name));
    if (!r.ok) return void out.push(unknown(id, base(m).item, r.missing ? `${l.registry} has no public package ${l.name}` : `${l.registry}: ${r.error}`));
    const { latest, settled, date } = pickVersions(r.value, cfg.waitDays);
    const exact = l.version && /^\d/.test(l.version) ? l.version : undefined;
    const current = r.value.versions.find((v) => v.version === (exact ?? r.value.latest));
    if (current?.deprecated) return void out.push({ ...base(m), id: `deprecated:${id}`, change: `${l.name} is deprecated: ${quote(current.deprecated, 160)}`, outcome: "broken", action: "replace", installed: current.version, source_url: r.value.url, next: "Find the replacement its publisher names." });
    if (!exact) return void out.push({
      ...base(m), id: `unpinned:${id}`, change: `Can start a new version of ${l.name} without asking you`, outcome: "notice", action: "review", available: settled ?? latest, source_url: r.value.url,
      next: settled ? `Pin it: ${l.name}${l.registry === "npm" ? "@" : "=="}${settled}` : "Every version is too new to recommend yet.",
    });
    const order = latest ? compare(exact, latest) : null;
    if (order === null) return void out.push(unknown(id, base(m).item, `can't compare ${quote(exact, 40)} with ${quote(latest ?? "the latest version", 40)}`));
    if (order >= 0) return;
    const ready = settled && (compare(exact, settled) ?? 0) < 0;
    out.push({ ...base(m), id: `update:${id}`, change: `A newer version of ${l.name} is available`, outcome: ready ? "update" : "wait", action: ready ? "update" : "wait", installed: exact, available: ready ? settled : latest, released_at: (ready ? r.value.versions.find((v) => v.version === settled)?.date : date)?.slice(0, 10), source_url: r.value.url, next: m.source.startsWith("plugin ") ? "It comes with that plugin, so it changes when the plugin does." : `Change the version in ${m.source}.` });
  });
  return out;
}

export const checkSkills = (inv: Inventory): Finding[] => inv.skills.filter((s) => s.broken).map((s) => ({ id: `broken:skill:${s.path}`, check: "tooling", item: `skill ${s.name}`, change: "It links to a folder that no longer exists", outcome: "broken", action: "remove", checked_at: today(), next: `Fix or remove the link at ${tilde(s.path)}` }));
