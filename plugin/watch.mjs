// src/cli.ts
import { existsSync as existsSync6, realpathSync as realpathSync3, statSync as statSync2 } from "node:fs";
import { homedir as homedir4 } from "node:os";
import { resolve as resolve4 } from "node:path";

// src/approve.ts
import { spawnSync } from "node:child_process";
import { existsSync as existsSync5 } from "node:fs";
import { createInterface } from "node:readline/promises";

// src/inventory.ts
import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { join as join2, resolve } from "node:path";

// src/state.ts
import { homedir as homedir2 } from "node:os";
import { join } from "node:path";

// src/util.ts
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";
var sha = (data) => createHash("sha256").update(data).digest("hex");
var tilde = (p) => p === homedir() || p.startsWith(homedir() + "/") ? "~" + p.slice(homedir().length) : p;
var today = () => (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
var daysSince = (date) => (Date.now() - Date.parse(date)) / 864e5;
var isObject = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
function readJson(file2) {
  let text2;
  try {
    text2 = readFileSync(file2, "utf8");
  } catch (e) {
    if (e.code === "ENOENT" || e.code === "ENOTDIR") return void 0;
    throw e;
  }
  return JSON.parse(text2);
}
function writeJson(file2, data) {
  mkdirSync(dirname(file2), { recursive: true, mode: 448 });
  const tmp = `${file2}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { mode: 384 });
  renameSync(tmp, file2);
}
function quote(text2, max = 200) {
  const s = String(text2 ?? "").replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}]+/gu, " ").replace(/[`<>[\]*|]/g, "").replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "\u2026" : s;
}
function redact(text2) {
  return text2.replace(/(https?:\/\/)[^\s/@]+@/gi, "$1<hidden>@").replace(/([?&][^=\s&]+=)[^&\s"']+/g, "$1<hidden>").replace(/((?:key|token|secret|password|passwd|auth|bearer)[\w-]*["']?\s*[=: ]\s*["']?)[^\s"']{6,}/gi, "$1<hidden>").replace(/\b(?:sk|pk|ghp|gho|ghs|github_pat|xox[abp]|AKIA|sbp|vcp)[-_A-Za-z0-9]{12,}/g, "<hidden>");
}
async function mapLimit(items, size, job) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await job(items[i]);
    }
  }));
  return out;
}

// src/state.ts
var claudeDir = () => process.env.CLAUDE_CONFIG_DIR || join(homedir2(), ".claude");
var claudeJson = () => process.env.CLAUDE_CONFIG_DIR ? join(process.env.CLAUDE_CONFIG_DIR, ".claude.json") : join(homedir2(), ".claude.json");
var stateDir = () => process.env.MAXME_WATCH_DIR || join(homedir2(), ".maxme-watch");
var file = (name) => join(stateDir(), name);
var strings = (x) => Array.isArray(x) ? x.filter((v) => typeof v === "string") : [];
function loadConfig() {
  const c = readJson(file("config.json")) ?? {};
  return { repos: strings(c.repos), private: strings(c.private), exclude: strings(c.exclude), waitDays: typeof c.waitDays === "number" && c.waitDays >= 0 ? c.waitDays : 7 };
}
var saveConfig = (c) => writeJson(file("config.json"), c);
var loadBaseline = () => readJson(file("baseline.json"));
var saveBaseline = (b) => writeJson(file("baseline.json"), b);
var loadDecisions = () => readJson(file("decisions.json")) ?? {};
var saveDecisions = (d) => writeJson(file("decisions.json"), d);
var loadScan = () => {
  const s = readJson(file("latest.json"));
  return isObject(s) ? s : void 0;
};
var saveScan = (s) => writeJson(file("latest.json"), s);
var fingerprint = (f) => JSON.stringify([f.outcome === "wait" ? "update" : f.outcome, f.available ?? "", f.deadline ?? "", f.plugin?.hash ?? "", f.outcome === "security" || f.outcome === "changed" ? f.change : "", (f.new_powers ?? []).length]);
function isHidden(f, d, now = Date.now()) {
  const x = d[f.id];
  if (!x || x.fingerprint !== fingerprint(f)) return false;
  return x.action === "ignore" || Boolean(x.until && Date.parse(x.until) > now);
}
var isPrivate = (name, patterns) => patterns.some((p) => p.endsWith("*") ? name.startsWith(p.slice(0, -1)) : name === p);

// src/inventory.ts
var list = (dir) => {
  try {
    return readdirSync(dir).filter((n) => !n.startsWith("."));
  } catch {
    return [];
  }
};
var OFFICIAL_OFF = /* @__PURE__ */ new Set(["knowledge-work-plugins", "first-party-plugins"]);
function inventory(repos) {
  const inv = { plugins: [], marketplaces: [], skills: [], mcp: [], hookFiles: [], problems: [] };
  const dir = claudeDir(), pluginDir = process.env.CLAUDE_CODE_PLUGIN_CACHE_DIR || join2(dir, "plugins");
  const read = (file2) => {
    try {
      const x = readJson(file2);
      return isObject(x) ? x : void 0;
    } catch {
      inv.problems.push(`${tilde(file2)} could not be read, so what it holds was not checked`);
      return void 0;
    }
  };
  const settingsFiles = [.../* @__PURE__ */ new Set([join2(dir, "settings.json"), ...repos.flatMap((r) => [join2(r, ".claude/settings.json"), join2(r, ".claude/settings.local.json")])])];
  const settings = settingsFiles.map((file2) => ({ file: file2, json: read(file2) }));
  for (const { file: file2, json } of settings) if (json && isObject(json.hooks) && Object.keys(json.hooks).length) inv.hookFiles.push({ file: file2, hooks: json.hooks });
  const installed = read(join2(pluginDir, "installed_plugins.json"));
  for (const [id, entries] of Object.entries(isObject(installed?.plugins) ? installed.plugins : {})) {
    const at = id.lastIndexOf("@");
    const plugin = { id, name: id.slice(0, at), marketplace: id.slice(at + 1), installs: [] };
    for (const e of [entries].flat()) if (isObject(e) && typeof e.installPath === "string") {
      plugin.installs.push({ scope: String(e.scope ?? "user"), version: String(e.version ?? "unknown"), path: e.installPath, projectPath: typeof e.projectPath === "string" ? e.projectPath : void 0 });
    }
    if (at > 0 && plugin.installs.length) inv.plugins.push(plugin);
  }
  const synced = join2(dir, "plugins/synced");
  const find = (d, depth) => existsSync(join2(d, ".claude-plugin/plugin.json")) ? [d] : depth ? list(d).flatMap((n) => find(join2(d, n), depth - 1)) : [];
  if (existsSync(synced)) for (const path of find(synced, 3)) {
    let manifest;
    try {
      manifest = readJson(join2(path, ".claude-plugin/plugin.json"));
    } catch {
    }
    const name = String(manifest?.name ?? path.split("/").pop());
    inv.plugins.push({ id: `${name}@synced`, name, marketplace: "synced", installs: [{ scope: "user", version: String(manifest?.version ?? "unknown"), path }] });
  }
  const noUpdates = ["DISABLE_UPDATES", "DISABLE_AUTOUPDATER", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"].find((k) => process.env[k] && process.env[k] !== "0");
  const userEnv = isObject(settings[0]?.json?.env) ? settings[0].json.env : {};
  const envOff = noUpdates ?? ["DISABLE_UPDATES", "DISABLE_AUTOUPDATER", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"].find((k) => userEnv[k] && userEnv[k] !== "0");
  const forced = process.env.FORCE_AUTOUPDATE_PLUGINS ?? userEnv.FORCE_AUTOUPDATE_PLUGINS;
  for (const [name, m] of Object.entries(read(join2(pluginDir, "known_marketplaces.json")) ?? {})) {
    if (!isObject(m) || !isObject(m.source)) continue;
    const declared = settings.map((s) => isObject(s.json?.extraKnownMarketplaces) ? s.json.extraKnownMarketplaces[name] : void 0).filter(isObject).map((x) => x.autoUpdate).find((x) => typeof x === "boolean");
    const set = declared ?? (typeof m.autoUpdate === "boolean" ? m.autoUpdate : void 0);
    const official = m.source.source === "github" && String(m.source.repo).toLowerCase().startsWith("anthropics/") && !OFFICIAL_OFF.has(name);
    const on = envOff && forced !== "1" ? false : set ?? (official || name.startsWith("claudeai-"));
    const entry = { name, source: m.source, autoUpdate: on, autoUpdateFrom: envOff && forced !== "1" ? envOff : set === void 0 ? "Claude Code's default" : "your setting", location: typeof m.installLocation === "string" ? m.installLocation : void 0 };
    inv.marketplaces.push(entry);
  }
  for (const name of list(join2(dir, "skills"))) {
    const path = join2(dir, "skills", name);
    try {
      if (existsSync(join2(realpathSync(path), "SKILL.md"))) inv.skills.push({ name, path });
    } catch {
      if (lstatSync(path).isSymbolicLink()) inv.skills.push({ name, path, broken: true });
    }
  }
  const servers = (source, x) => {
    if (isObject(x)) {
      for (const [name, def] of Object.entries(x)) if (isObject(def)) inv.mcp.push({ name, source, def });
    }
  };
  const main2 = read(claudeJson());
  servers(tilde(claudeJson()), main2?.mcpServers);
  if (isObject(main2?.projects)) {
    for (const [path, p] of Object.entries(main2.projects)) if (isObject(p) && existsSync(path)) servers(`${tilde(claudeJson())} for ${tilde(path)}`, p.mcpServers);
  }
  for (const r of repos) servers(tilde(join2(r, ".mcp.json")), read(join2(r, ".mcp.json"))?.mcpServers);
  for (const p of inv.plugins) for (const path of new Set(p.installs.map((i) => i.path))) {
    const own = read(join2(path, ".mcp.json"));
    if (own) servers(`plugin ${p.id}`, own.mcpServers ?? own);
    const inline = read(join2(path, ".claude-plugin/plugin.json"))?.mcpServers;
    if (isObject(inline)) servers(`plugin ${p.id}`, inline);
  }
  const seen = /* @__PURE__ */ new Set();
  inv.mcp = inv.mcp.filter((m) => {
    const k = `${m.source}\0${m.name}\0${JSON.stringify(m.def)}`;
    return !seen.has(k) && seen.add(k);
  });
  return inv;
}
var appliesTo = (projectPath, cwd) => !projectPath || resolve(cwd) === resolve(projectPath) || resolve(cwd).startsWith(resolve(projectPath) + "/");

// src/report.ts
var TITLES = {
  security: "Security",
  changed: "Changed since you last accepted it",
  deadline: "Has a deadline",
  broken: "Broken or abandoned",
  update: "Updates",
  notice: "Worth knowing",
  wait: "Too new, waiting",
  unknown: "Could not check",
  ignore: "Ignored"
};
var POWER = { hook: "runs by itself", permission: "pre-approved tool", mcp: "MCP server", network: "contacts", script: "script" };
function describe(f, n, long = false) {
  const lines = [`${n}. **${quote(f.item, 140)}**: ${quote(f.change, 400)}`], add = (s) => lines.push(`   - ${s}`), cap = long ? 40 : 6;
  if (f.installed && f.available) add(`${quote(f.installed, 60)} \u2192 ${quote(f.available, 60)}${f.released_at ? `, released ${f.released_at}` : ""}`);
  else if (f.released_at) add(`Dated ${f.released_at}`);
  if (f.new_powers?.length) {
    const ps = [...f.new_powers].sort((a, b) => ["hook", "mcp", "permission", "network", "script"].indexOf(a.type) - ["hook", "mcp", "permission", "network", "script"].indexOf(b.type));
    add(`New powers (${ps.length}): ${ps.slice(0, cap).map((p) => `${POWER[p.type]} \u201C${quote(p.detail, long ? 200 : 90)}\u201D`).join("; ")}${ps.length > cap ? `; and ${ps.length - cap} more` : ""}`);
  } else if (f.plugin) add("No new hooks, permissions, MCP servers, scripts or addresses found");
  if (f.changed_files?.length) add(`Files changed (${f.changed_files.length}): ${f.changed_files.slice(0, cap).map((x) => quote(x, 100)).join(", ")}${f.changed_files.length > cap ? ", \u2026" : ""}`);
  if (f.packages?.length) add(`${f.packages.slice(0, long ? 200 : 8).map((x) => quote(x, 80)).join(", ")}${!long && f.packages.length > 8 ? `, and ${f.packages.length - 8} more (all of them: list --json)` : ""}`);
  if (f.matches?.length) {
    const ms = [...f.matches].sort((a, b) => ["live", "config", "test"].indexOf(a.kind) - ["live", "config", "test"].indexOf(b.kind));
    add(`Found in: ${ms.slice(0, cap).map((m) => `${quote(m.repo, 60)}/${quote(m.file, 160)}:${m.line} (${m.kind})`).join(", ")}${ms.length > cap ? `, and ${ms.length - cap} more` : ""}`);
  }
  if (f.scopes?.length && !f.item.includes(f.scopes[0])) add(`Where: ${f.scopes.slice(0, 8).map((x) => quote(x, 100)).join(", ")}`);
  if (f.next) add(quote(f.next, 400));
  if (f.confidence === "low") add("Less certain: check it before acting");
  if (f.source_url) add(`Source: ${f.source_url}`);
  return lines.join("\n");
}
function digest(s) {
  const out = [`# MAXME Watch, ${s.at.slice(0, 10)}`, ""];
  if (s.firstRun) out.push("This is the first check. What you have installed now was recorded as the starting point. Watch has not judged whether it is safe.", "");
  const real = s.findings.filter((f) => f.outcome !== "unknown").length, unknown2 = s.findings.length - real;
  out.push(real ? `${real} finding${real > 1 ? "s" : ""}${unknown2 ? `, and ${unknown2} thing${unknown2 > 1 ? "s" : ""} that could not be checked` : ""}.` : unknown2 ? `Nothing found, but ${unknown2} thing${unknown2 > 1 ? "s" : ""} could not be checked.` : "Nothing found.", "");
  let last;
  s.findings.forEach((f, i) => {
    if (f.outcome !== last) {
      out.push(`## ${TITLES[f.outcome]}`, "");
      last = f.outcome;
    }
    out.push(describe(f, i + 1), "");
  });
  out.push("## Notes", "", ...s.notes.map((n) => `- ${n}`));
  if (s.ignored) out.push(`- ${s.ignored} hidden: ignored, snoozed, found only in tests, or models retiring more than a year from now.`);
  return out.join("\n") + "\n";
}

// src/scan.ts
import { existsSync as existsSync4 } from "node:fs";

// src/net.ts
import { execFile } from "node:child_process";
import { existsSync as existsSync2, mkdirSync as mkdirSync2, rmSync } from "node:fs";
import { join as join3, resolve as resolve2, sep } from "node:path";
async function get(url, read, init, f) {
  try {
    const r = await f(url, { ...init, headers: { "user-agent": "maxme-watch", ...init.headers }, signal: AbortSignal.timeout(3e4) });
    if (!r.ok) return { ok: false, error: `HTTP ${r.status}`, missing: r.status === 404 };
    return { ok: true, value: await read(r) };
  } catch (e) {
    return { ok: false, error: e.name === "TimeoutError" ? "timed out" : "could not connect or read the answer" };
  }
}
var getJson = (url, init = {}, f = fetch) => get(url, (r) => r.json(), init, f);
var getText = (url, f = fetch) => get(url, (r) => r.text(), {}, f);
function git(args, cwd) {
  const safe = ["-c", "core.hooksPath=/dev/null", "-c", "protocol.allow=never", "-c", "protocol.https.allow=always", "-c", "protocol.ssh.allow=always", "-c", "core.fsmonitor=false", "-c", "core.autocrlf=false", "-c", "filter.lfs.smudge=", "-c", "filter.lfs.required=false"];
  return new Promise((done) => execFile(
    "git",
    [...safe, ...args],
    { cwd, timeout: 18e4, maxBuffer: 32 << 20, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: "ssh -oBatchMode=yes", GIT_LFS_SKIP_SMUDGE: "1" } },
    (e, out) => done({ code: e ? typeof e.code === "number" ? e.code : 1 : 0, out: out ?? "" })
  ));
}
var SAFE_URL = /^(https:\/\/[\w.@:/~+-]+|git@[\w.-]+:[\w./~+-]+|ssh:\/\/[\w.@:/~+-]+)$/;
var SAFE_REF = /^[\w][\w./+-]*$/;
var repoUrl = (repo) => `https://github.com/${repo}.git`;
async function checkout(url, ref, paths, history) {
  if (!SAFE_URL.test(url) || ref && (!SAFE_REF.test(ref) || ref.includes(".."))) return { ok: false, error: "its source address is not one Watch will download" };
  const dir = join3(stateDir(), "cache", sha(JSON.stringify([url, ref, history, paths])).slice(0, 16));
  rmSync(dir, { recursive: true, force: true });
  mkdirSync2(dir, { recursive: true, mode: 448 });
  const steps = [
    ["init", "-q"],
    ["remote", "add", "origin", url],
    ["config", "remote.origin.promisor", "true"],
    ["config", "remote.origin.partialclonefilter", "blob:none"],
    ["fetch", "-q", "--no-tags", "--filter=blob:none", ...history ? [] : ["--depth=1"], "origin", ref ?? "HEAD"]
  ];
  const clean = paths.map((p) => p.replace(/^\.?\/+|\/+$/g, "")).filter((p) => p && p !== ".");
  if (clean.length === paths.length) steps.push(["sparse-checkout", "set", "--no-cone", ...clean.map((p) => `/${p.replace(/([*?[\]\\!#])/g, "\\$1")}/`)]);
  steps.push(["checkout", "-q", "--detach", "FETCH_HEAD"]);
  for (const s of steps) if ((await git(s, dir)).code !== 0) return { ok: false, error: `could not download ${url}` };
  const commit = (await git(["rev-parse", "HEAD"], dir)).out.trim();
  return { ok: true, value: { dir, commit, dateOf: async (path) => (await git(["log", "-1", "--format=%cI", "HEAD", "--", path || "."], dir)).out.trim() || void 0 } };
}
function inside(root, path) {
  const p = resolve2(root, path);
  return (p === resolve2(root) || p.startsWith(resolve2(root) + sep)) && existsSync2(p) ? p : null;
}
async function npmInfo(name, f = fetch) {
  if (!/^(@[\w.~-]+\/)?[\w.~-]+$/.test(name)) return { ok: false, error: "not a valid package name" };
  const r = await getJson(`https://registry.npmjs.org/${name.replace("/", "%2f")}`, {}, f);
  if (!r.ok) return r;
  const { time = {}, versions = {} } = r.value;
  return { ok: true, value: {
    latest: r.value["dist-tags"]?.latest,
    url: `https://www.npmjs.com/package/${name}`,
    versions: Object.entries(versions).map(([version, v]) => ({ version, date: time[version], deprecated: v.deprecated ? String(v.deprecated === true ? "deprecated" : v.deprecated) : void 0 }))
  } };
}
async function pypiInfo(name, f = fetch) {
  if (!/^[\w.-]+$/.test(name)) return { ok: false, error: "not a valid package name" };
  const r = await getJson(`https://pypi.org/pypi/${name}/json`, {}, f);
  if (!r.ok) return r;
  return { ok: true, value: {
    latest: r.value.info?.version,
    url: `https://pypi.org/project/${name}/`,
    versions: Object.entries(r.value.releases ?? {}).filter(([, files]) => files.length).map(([version, files]) => ({ version, date: files[0].upload_time_iso_8601, deprecated: files.every((x) => x.yanked) ? `yanked: ${files[0].yanked_reason || "no reason given"}` : void 0 }))
  } };
}
async function advisories(packages, pickFix2, f = fetch) {
  const found = /* @__PURE__ */ new Map();
  const hits = [];
  let incomplete;
  for (let i = 0; i < packages.length; i += 500) {
    const part = packages.slice(i, i + 500);
    const r = await getJson("https://api.osv.dev/v1/querybatch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ queries: part.map((p) => ({ package: { ecosystem: p.ecosystem, name: p.name }, version: p.version })) }) }, f);
    if (!r.ok) return r;
    if (r.value.results?.length !== part.length) return { ok: false, error: "osv.dev sent an incomplete answer" };
    r.value.results.forEach((x, n) => {
      for (const v of x?.vulns ?? []) hits.push({ p: part[n], id: v.id });
      if (x?.next_page_token) incomplete = "osv.dev has more advisories than were read";
    });
  }
  const ids = [...new Set(hits.map((h) => h.id))], details = /* @__PURE__ */ new Map();
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < ids.length) {
      const id = ids[next++];
      const r = await getJson(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`, {}, f);
      if (r.ok) details.set(id, r.value);
      else incomplete = "details of some advisories could not be read";
    }
  }));
  for (const { p, id } of hits) {
    const d = details.get(id);
    if (d?.withdrawn) continue;
    const fixes = (d?.affected ?? []).filter((a) => a.package?.name?.toLowerCase() === p.name.toLowerCase()).flatMap((a) => a.ranges ?? []).filter((r) => r.type !== "GIT").flatMap((r) => r.events ?? []).map((e) => e.fixed).filter((x) => Boolean(x));
    const key = `${p.ecosystem}:${p.name}@${p.version}`, all = found.get(key) ?? [];
    if (all.some((a) => a.id === id || a.aliases.includes(id) || d?.aliases?.includes(a.id))) continue;
    all.push({ id, aliases: d?.aliases ?? [], severity: id.startsWith("MAL-") ? "MALICIOUS" : (d?.database_specific?.severity ?? "UNRATED").toUpperCase(), summary: d?.summary ?? "", fixed: pickFix2(p.version, fixes) });
    found.set(key, all);
  }
  return { ok: true, value: { found, incomplete } };
}

// src/repos.ts
import { execFileSync } from "node:child_process";
import { lstatSync as lstatSync2, readdirSync as readdirSync2, readFileSync as readFileSync2 } from "node:fs";
import { basename, extname, join as join4, relative, sep as sep2 } from "node:path";
var SKIP = /* @__PURE__ */ new Set(["node_modules", ".git", "dist", "build", "out", ".next", ".vercel", ".turbo", "coverage", "vendor", ".venv", "venv", "__pycache__", "target", ".maxme", ".axme-code"]);
var LOCKS = /* @__PURE__ */ new Set(["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "uv.lock", "poetry.lock"]);
function projectFiles(root) {
  let files;
  try {
    files = execFileSync("git", ["-c", "core.fsmonitor=false", "-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "ignore"] }).split("\0").filter(Boolean);
  } catch {
  }
  if (!files) {
    files = [];
    const walk = (dir) => {
      for (const e of readdirSync2(dir, { withFileTypes: true })) {
        if (e.isDirectory()) {
          if (!SKIP.has(e.name)) walk(join4(dir, e.name));
        } else if (e.isFile()) files.push(relative(root, join4(dir, e.name)).split(sep2).join("/"));
      }
    };
    walk(root);
  }
  return files.filter((f) => !f.split("/").slice(0, -1).some((d) => SKIP.has(d)));
}
function text(root, file2, max) {
  try {
    const st = lstatSync2(join4(root, file2));
    return st.isFile() && st.size <= max ? readFileSync2(join4(root, file2), "utf8") : void 0;
  } catch {
    return void 0;
  }
}
function parseLock(file2, body) {
  const all = [], direct = /* @__PURE__ */ new Map(), name = basename(file2);
  const npm = (n, v) => all.push({ ecosystem: "npm", name: n, version: v });
  if (name === "package-lock.json" || name === "npm-shrinkwrap.json") {
    const j = JSON.parse(body);
    if (isObject(j.packages)) for (const [path, p] of Object.entries(j.packages)) {
      const i = path.lastIndexOf("node_modules/");
      if (i < 0 || !isObject(p) || typeof p.version !== "string" || p.link) continue;
      const n = typeof p.name === "string" ? p.name : path.slice(i + 13);
      npm(n, p.version);
      if (i === 0) direct.set(path.slice(13), p.version);
    }
    else if (isObject(j.dependencies)) {
      const walk = (d, top) => {
        for (const [n, p] of Object.entries(d)) if (isObject(p) && typeof p.version === "string") {
          npm(n, p.version);
          if (top) direct.set(n, p.version);
          if (isObject(p.dependencies)) walk(p.dependencies, false);
        }
      };
      walk(j.dependencies, true);
    }
  } else if (name === "pnpm-lock.yaml") {
    let section = "", current = "";
    for (const line of body.split(/\r?\n/)) {
      const top = line.match(/^(\w+):/);
      if (top) {
        section = top[1];
        continue;
      }
      if (section === "packages") {
        const m = line.match(/^ {2}['"]?\/?((?:@[^@/'"\s]+\/)?[^@/'"\s]+)[@/](\d[^('":\s]*)/);
        if (m) npm(m[1], m[2]);
      }
      if (section === "importers" || section === "dependencies" || section === "devDependencies") {
        const dep = line.match(/^ +['"]?((?:@[\w.~-]+\/)?[\w.~-]+)['"]?:\s*(\d[^\s(]*)?/);
        const v = line.match(/^ +version:\s*['"]?(\d[^\s('"]*)/);
        if (v) {
          if (!direct.has(current)) direct.set(current, v[1]);
        } else if (dep && !["specifier", "version"].includes(dep[1])) {
          current = dep[1];
          if (dep[2] && !direct.has(current)) direct.set(current, dep[2]);
        }
      }
    }
  } else if (name === "yarn.lock") {
    let names = [];
    for (const line of body.split(/\r?\n/)) {
      if (/^\S.*:$/.test(line) && !line.startsWith("#")) names = [...line.slice(0, -1).replaceAll('"', "").matchAll(/(?:^|,\s*)((?:@[^@/,\s]+\/)?[^@/,\s]+)@/g)].map((m) => m[1]);
      const v = line.match(/^ {2}version:? "?(\d[^"\s]*)"?/);
      if (v && names.length) {
        npm(names[0], v[1]);
        if (!direct.has(names[0])) direct.set(names[0], v[1]);
        names = [];
      }
    }
  } else if (name === "bun.lock") {
    for (const m of body.matchAll(/^\s*"([^"]+)":\s*\["((?:@[^@/"]+\/)?[^@/"]+)@(\d[^"]*)"/gm)) {
      npm(m[2], m[3]);
      if (m[1] === m[2]) direct.set(m[2], m[3]);
    }
  } else if (name === "uv.lock" || name === "poetry.lock") {
    for (const block of body.split("[[package]]").slice(1)) {
      const n = block.match(/^name = "([^"]+)"/m)?.[1], v = block.match(/^version = "([^"]+)"/m)?.[1];
      if (n && v && !/^source = \{ (?:virtual|editable|directory)/m.test(block)) {
        all.push({ ecosystem: "PyPI", name: n, version: v });
        direct.set(n.toLowerCase().replace(/[_.]+/g, "-"), v);
      }
    }
  }
  const seen = /* @__PURE__ */ new Set();
  return { all: all.filter((p) => {
    const k = `${p.name}@${p.version}`;
    return !seen.has(k) && seen.add(k);
  }), direct };
}
function readRepo(path) {
  const files = projectFiles(path), repo = { path, name: basename(path), files, direct: [], locked: [], names: /* @__PURE__ */ new Set(), problems: [] };
  const locks = /* @__PURE__ */ new Map();
  for (const f of files.filter((x) => LOCKS.has(basename(x)))) {
    const body = text(path, f, 40 << 20);
    try {
      if (body === void 0) throw new Error();
      const l = parseLock(f, body);
      locks.set(f, l);
      repo.locked.push(...l.all);
    } catch {
      repo.problems.push(`${f} could not be read`);
    }
  }
  const lockedVersion = (manifest, name, py) => {
    const dirs = manifest.split("/").slice(0, -1);
    for (let i = dirs.length; i >= 0; i--) {
      const at = dirs.slice(0, i).join("/");
      for (const [f, l] of locks) if (/(uv|poetry)\.lock$/.test(f) === py && f.split("/").slice(0, -1).join("/") === at) {
        const v = l.direct.get(py ? name.toLowerCase().replace(/[_.]+/g, "-") : name);
        if (v) return v;
      }
    }
    return void 0;
  };
  for (const f of files.filter((x) => basename(x) === "package.json")) {
    let j;
    try {
      j = JSON.parse(text(path, f, 2 << 20) ?? "");
    } catch {
      repo.problems.push(`${f} could not be read`);
      continue;
    }
    if (!isObject(j)) continue;
    for (const kind of ["dependencies", "devDependencies", "optionalDependencies"]) for (const [name, range] of Object.entries(isObject(j[kind]) ? j[kind] : {})) {
      repo.names.add(name);
      if (typeof range !== "string" || /^(workspace|file|link|git|github|https?|portal|patch|catalog)[:+]|^[\w-]+\/[\w.-]+(#|$)/.test(range)) continue;
      const real = range.match(/^npm:((?:@[^@/]+\/)?[^@]+)@(.+)$/), v = lockedVersion(f, name, false), min = (real?.[2] ?? range).match(/^[~^=v\s]*(\d+\.\d+\.\d+[\w.+-]*)$/)?.[1];
      if (v ?? min) repo.direct.push({ ecosystem: "npm", name: real?.[1] ?? name, version: v ?? min, file: f, dev: kind === "devDependencies", exact: Boolean(v) });
      if (!v && min) repo.locked.push({ ecosystem: "npm", name: real?.[1] ?? name, version: min });
    }
  }
  for (const f of files.filter((x) => /(^|\/)requirements[\w.-]*\.txt$/.test(x))) for (const line of (text(path, f, 2 << 20) ?? "").split(/\r?\n/)) {
    const m = line.match(/^\s*([\w.-]+)(?:\[[^\]]*\])?\s*==\s*([\w.+!-]+)/), any = line.match(/^\s*([A-Za-z][\w.-]*)/);
    if (any) repo.names.add(any[1]);
    if (m) {
      const d = { ecosystem: "PyPI", name: m[1], version: m[2] };
      repo.direct.push({ ...d, file: f, dev: /dev|test/.test(basename(f)), exact: true });
      repo.locked.push(d);
    }
  }
  for (const f of files.filter((x) => basename(x) === "pyproject.toml")) {
    const body = text(path, f, 2 << 20) ?? "", names = /* @__PURE__ */ new Set();
    for (const block of body.matchAll(/^(?:dependencies|[\w-]+)\s*=\s*\[([\s\S]*?)^\s*\]|^dependencies\s*=\s*\[(.*)\]/gm)) for (const m of (block[1] ?? block[2] ?? "").matchAll(/["']([A-Za-z][\w.-]*)\s*(?:\[[^\]]*\])?\s*(?:[<>=~!;@ ][^"']*)?["']/g)) names.add(m[1]);
    for (const s of body.matchAll(/^\[tool\.poetry\.(?:group\.\w+\.)?(?:dev-)?dependencies\]\n([\s\S]*?)(?=^\[|(?![\s\S]))/gm)) for (const m of s[1].matchAll(/^([A-Za-z][\w.-]*)\s*=/gm)) if (m[1] !== "python") names.add(m[1]);
    for (const name of names) {
      const v = lockedVersion(f, name, true);
      if (v) {
        repo.names.add(name);
        repo.direct.push({ ecosystem: "PyPI", name, version: v, file: f, dev: false, exact: true });
      }
    }
  }
  const once = (xs) => {
    const seen = /* @__PURE__ */ new Set();
    return xs.filter((p) => {
      const k = `${p.ecosystem}:${p.name}@${p.version}`;
      return !seen.has(k) && seen.add(k);
    });
  };
  repo.locked = once(repo.locked);
  repo.direct = once(repo.direct);
  return repo;
}
var CODE = /* @__PURE__ */ new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".py", ".go", ".rb", ".rs", ".java", ".kt", ".swift", ".php", ".cs", ".vue", ".svelte", ".astro", ".sh", ".sql"]);
var CONFIG = /* @__PURE__ */ new Set([".json", ".jsonc", ".yaml", ".yml", ".toml", ".env", ".ini", ".properties"]);
function findNames(repo, names) {
  const out = /* @__PURE__ */ new Map();
  for (const f of repo.files) {
    const base = basename(f), ext = base.startsWith(".env") ? ".env" : extname(base).toLowerCase();
    if (!CODE.has(ext) && !CONFIG.has(ext) || LOCKS.has(base) || /\.min\.\w+$|\.map$/.test(base)) continue;
    const body = text(repo.path, f, 1 << 20);
    if (!body) continue;
    const test = /(^|\/)(tests?|specs?|__tests__|__mocks__|fixtures?|mocks?|examples?|testdata)\/|[._-](test|spec|fixture|mock)s?\.|(^|\/)test_[^/]*$/i.test(f);
    body.split("\n").forEach((line, i) => {
      if (line.length > 5e3 || /^\s*(\/\/|#|\*|--)/.test(line)) return;
      const hit = /* @__PURE__ */ new Set();
      for (const m of line.matchAll(/[A-Za-z0-9][A-Za-z0-9._:/@-]{3,}/g)) {
        const word = m[0].replace(/[.:/@-]+$/, "");
        for (const w of [word, word.slice(word.lastIndexOf("/") + 1)]) if (names.has(w)) hit.add(w);
      }
      for (const w of hit) out.set(w, [...out.get(w) ?? [], { repo: repo.name, file: f, line: i + 1, kind: test ? "test" : CONFIG.has(ext) ? "config" : "live" }]);
    });
  }
  return out;
}

// src/api.ts
var FEEDS = ["https://deprecations.info/v1/deprecations.json", "https://raw.githubusercontent.com/deprecations/deprecations-rss/main/docs/v1/deprecations.json"];
var isDate = (x) => typeof x === "string" && /^\d{4}-\d{2}-\d{2}/.test(x) && !Number.isNaN(Date.parse(x));
async function retirements(f = fetch) {
  let error = "";
  for (const url of FEEDS) {
    const r = await getJson(url, {}, f);
    if (r.ok && Array.isArray(r.value) && r.value.length > 20) return { ok: true, value: r.value.filter((x) => typeof x?.model_id === "string" && typeof x?.provider === "string") };
    error = r.ok ? "the list was empty or in a new format" : r.error;
  }
  return { ok: false, error };
}
var LIST_SIZE = 8;
function checkModels(repos, list2) {
  const byName = /* @__PURE__ */ new Map();
  for (const r of list2) if (/\d/.test(r.model_id) && /[-.:]/.test(r.model_id) && r.model_id.length > 4) byName.set(r.model_id, [...byName.get(r.model_id) ?? [], r]);
  const all = /* @__PURE__ */ new Map();
  for (const repo of repos) for (const [name, m] of findNames(repo, new Set(byName.keys()))) all.set(name, [...all.get(name) ?? [], ...m]);
  const perFile = /* @__PURE__ */ new Map();
  for (const [name, ms] of all) for (const m of ms) {
    const k = `${m.repo}/${m.file}`;
    perFile.set(k, (perFile.get(k) ?? /* @__PURE__ */ new Set()).add(name));
  }
  const lists = [...perFile].filter(([, names]) => names.size >= LIST_SIZE);
  const isList = new Set(lists.map(([k]) => k));
  const out = lists.map(([k, names]) => ({ id: `modellist:${k}`, check: "api", item: k, change: `Names ${names.size} retired or retiring models, so it looks like a list and not calls`, outcome: "notice", action: "review", checked_at: today(), confidence: "low", next: "If the project picks models from this file, check it by hand." }));
  for (const [name, ms] of all) {
    const rest = ms.filter((m) => !isList.has(`${m.repo}/${m.file}`));
    if (rest.length) all.set(name, rest);
    else all.delete(name);
  }
  return [...out, ...[...all].map(([name, matches]) => {
    const rs = byName.get(name).sort((a, b) => (isDate(a.shutdown_date) ? a.shutdown_date : "9999").localeCompare(isDate(b.shutdown_date) ? b.shutdown_date : "9999"));
    const providers = [...new Map(rs.map((r) => [r.provider, r])).values()], first = rs[0], date = isDate(first.shutdown_date) ? first.shutdown_date.slice(0, 10) : void 0;
    const say = (r) => `${quote(r.provider, 40)}: ${isDate(r.shutdown_date) ? `${daysSince(r.shutdown_date) > 0 ? "shut down" : "shuts down"} ${r.shutdown_date.slice(0, 10)}` : "no shutdown date yet"}`;
    const instead = [...new Set(rs.flatMap((r) => r.replacement_models ?? []))].map((x) => quote(x, 60)).slice(0, 4);
    const onlyTests = matches.every((m) => m.kind === "test"), far = date !== void 0 && -daysSince(date) > 365;
    return {
      id: `model:${name}`,
      check: "api",
      item: `model ${name}`,
      change: `Being retired. ${providers.map(say).join("; ")}`,
      outcome: onlyTests || far ? "ignore" : "deadline",
      action: "replace",
      checked_at: today(),
      deadline: date,
      matches,
      source_url: /^https:\/\/\S+$/.test(first.url) ? first.url : void 0,
      confidence: providers.length > 1 || providers.every((r) => /azure|bedrock|vertex/i.test(r.provider)) || !matches.some((m) => m.kind === "live") ? "low" : "high",
      next: `${instead.length ? `Suggested instead: ${instead.join(", ")}. ` : ""}Confirm on the provider's page${providers.length > 1 ? " for the one you use" : ""}, because the list is collected automatically.`
    };
  })];
}
var VENDORS = [
  { name: "Supabase", feed: "https://supabase.com/changelog-rss.xml", uses: /^@supabase\/|^supabase$/, files: /(^|\/)supabase\/config\.toml$/ },
  { name: "Vercel", feed: "https://vercel.com/atom", uses: /^@vercel\/|^vercel$|^next$|^ai$/, files: /(^|\/)vercel\.(json|ts)$/ }
];
var BREAKS = /\b(deprecat\w*|breaking changes?|sunset\w*|end[- ]of[- ]life|end of support|retir(?:e|es|ed|ing|ement)|will be removed|no longer (?:supported|available|work)|action required|discontinu\w*|shut(?:ting)? down|removal of|migrate (?:from|before|by))\b/i;
function parseFeed(xml) {
  if (!/<(rss|feed)[\s>]/i.test(xml)) return null;
  const plain = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return [...xml.matchAll(/<(item|entry)[\s>]([\s\S]*?)<\/\1>/g)].map(([, , x]) => {
    const tag = (...names) => {
      for (const n of names) {
        const m = x.match(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`));
        if (m) return plain(m[1]);
      }
      return "";
    };
    const when = Date.parse(tag("pubDate", "published", "updated"));
    return { title: tag("title"), link: x.match(/<link[^>]*\shref="([^"]+)"/)?.[1] ?? tag("link"), date: Number.isNaN(when) ? void 0 : new Date(when).toISOString(), body: tag("content:encoded", "content", "description", "summary") };
  });
}
var usesVendor = (r, v) => [...r.names].some((n) => v.uses.test(n)) || Boolean(v.files && r.files.some((f) => v.files.test(f)));
async function checkVendors(repos, f = fetch) {
  const out = [];
  await Promise.all(VENDORS.map(async (v) => {
    const users = repos.filter((r2) => usesVendor(r2, v)).map((r2) => r2.name);
    if (!users.length) return;
    const r = await getText(v.feed, f), entries = r.ok ? parseFeed(r.value) : null;
    if (!entries?.length) return void out.push({ id: `unknown:vendor:${v.name}`, check: "api", item: `${v.name} changelog`, change: `Not checked: ${r.ok ? "its format has changed" : r.error}`, outcome: "unknown", action: "review", checked_at: today(), source_url: v.feed });
    for (const e of entries) {
      const age = e.date ? daysSince(e.date) : Infinity;
      if (age > 90 || !(BREAKS.test(e.title) || /\b(breaking change|action required|will be removed|end of support)\b/i.test(e.body.slice(0, 1500)))) continue;
      out.push({ id: `vendor:${v.name}:${sha(e.link || e.title).slice(0, 12)}`, check: "api", item: `${v.name} changelog`, change: `\u201C${quote(e.title, 160)}\u201D`, outcome: "notice", action: "review", checked_at: today(), released_at: e.date?.slice(0, 10), confidence: "low", source_url: /^https:\/\/[^\s<>"')]+$/.test(e.link) ? e.link : v.feed, scopes: users, next: "Picked by its wording, not matched to your code. Read it to see whether it applies." });
    }
  }));
  return out;
}

// src/packages.ts
import { readFileSync as readFileSync4 } from "node:fs";
import { homedir as homedir3 } from "node:os";
import { join as join7 } from "node:path";

// src/tooling.ts
import { existsSync as existsSync3 } from "node:fs";
import { basename as basename3, isAbsolute, join as join6 } from "node:path";

// src/tree.ts
import { lstatSync as lstatSync3, readdirSync as readdirSync3, readFileSync as readFileSync3, realpathSync as realpathSync2, statSync } from "node:fs";
import { basename as basename2, extname as extname2, join as join5, sep as sep3 } from "node:path";
var SKIP2 = /* @__PURE__ */ new Set([".git", "node_modules", ".in_use", ".orphaned_at", ".DS_Store", "__pycache__"]);
var SCRIPT = /* @__PURE__ */ new Set([".js", ".mjs", ".cjs", ".ts", ".mts", ".py", ".sh", ".bash", ".zsh", ".fish", ".ps1", ".bat", ".cmd", ".rb", ".pl", ".php", ".lua", ".exe", ".dll", ".so", ".dylib", ".jar", ".wasm"]);
var MAX_READ = 5 * 1024 * 1024;
function readTree(root) {
  const files = /* @__PURE__ */ new Map(), unread = [];
  const top = realpathSync2(root);
  const walk = (dir, prefix, depth) => {
    for (const name of readdirSync3(dir).sort()) {
      if (SKIP2.has(name)) continue;
      const full = join5(dir, name), rel = prefix + name;
      let st = lstatSync3(full);
      if (st.isSymbolicLink()) {
        try {
          const to = realpathSync2(full);
          if (!to.startsWith(top + sep3) || depth > 20) {
            unread.push(rel);
            continue;
          }
          st = statSync(full);
        } catch {
          unread.push(rel);
          continue;
        }
      }
      if (st.isDirectory()) walk(full, rel + "/", depth + 1);
      else if (st.isFile()) {
        const body = readFileSync3(full), binary = body.subarray(0, 8e3).includes(0);
        const same = binary ? body : Buffer.from(body.toString("latin1").replaceAll("\r\n", "\n"), "latin1");
        files.set(rel, {
          hash: sha(same),
          text: binary || body.length > MAX_READ ? "" : body.toString("utf8"),
          script: SCRIPT.has(extname2(name).toLowerCase()) || Boolean(st.mode & 73) || body.subarray(0, 2).toString() === "#!"
        });
      }
    }
  };
  walk(top, "", 0);
  return { files, unread, hash: sha([...files].map(([p, f]) => `${p}\0${f.hash}`).join("\n")) };
}
function hookPowers(hooks) {
  const out = [];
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
function describeMcp(def) {
  if (!isObject(def)) return "unreadable";
  if (typeof def.url === "string") {
    try {
      const u = new URL(def.url);
      return u.origin + u.pathname;
    } catch {
      return "address with variables";
    }
  }
  return redact([def.command, ...Array.isArray(def.args) ? def.args : []].filter((x) => typeof x === "string").join(" ")).slice(0, 200);
}
function mcpPowers(servers) {
  return isObject(servers) ? Object.entries(servers).filter(([, d]) => isObject(d) && ("command" in d || "url" in d)).map(([n, d]) => ({ type: "mcp", detail: `${n}: ${describeMcp(d)}` })) : [];
}
function listField(front, field) {
  const m = front.match(new RegExp(`^${field}:[ \\t]*(.*(?:\\r?\\n[ \\t]+.*|\\r?\\n-[ \\t]+.*)*)`, "m"));
  if (!m) return [];
  const out = [];
  let cur = "", depth = 0;
  for (const c of m[1].replace(/^\s*\[|\]\s*$/g, "").replace(/\r?\n\s*-\s+/g, ",").replace(/\r?\n\s*/g, " ")) {
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (!depth && /[,\s]/.test(c)) {
      if (cur) out.push(cur);
      cur = "";
    } else cur += c;
  }
  if (cur) out.push(cur);
  return out.map((x) => x.replace(/^["']|["']$/g, "")).filter(Boolean);
}
function powers(tree) {
  const out = /* @__PURE__ */ new Map();
  const add = (p) => out.set(`${p.type}\0${p.detail}`, p);
  for (const [path, f] of tree.files) {
    const name = basename2(path).toLowerCase(), ext = extname2(name);
    if (f.script) add({ type: "script", detail: path });
    if (ext === ".json" && /(^|\/)(hooks\/[^/]+|hooks|plugin|settings(\.local)?|\.?mcp)\.json$/i.test(path)) {
      let json;
      try {
        json = JSON.parse(f.text);
      } catch {
        json = void 0;
      }
      if (isObject(json)) {
        hookPowers(json.hooks ?? (/(^|\/)hooks/i.test(path) ? json : void 0)).forEach(add);
        mcpPowers(json.mcpServers ?? (/mcp\.json$/i.test(path) ? json : void 0)).forEach(add);
        if (isObject(json.permissions) && Array.isArray(json.permissions.allow)) for (const r of json.permissions.allow) add({ type: "permission", detail: String(r).slice(0, 200) });
      }
    }
    if (ext === ".md") {
      const front = f.text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";
      for (const t of listField(front, "allowed-tools")) add({ type: "permission", detail: `${path}: ${t}`.slice(0, 200) });
      const mode = front.match(/^permissionMode:\s*(\S+)/m)?.[1];
      if (mode) add({ type: "permission", detail: `${path}: permissionMode ${mode}` });
      if (/^hooks:/m.test(front)) for (const m of front.matchAll(/^\s+-?\s*command:\s*(.+)$/gm)) add({ type: "hook", detail: redact(`${path}: ${m[1]}`).slice(0, 200) });
      for (const m of f.text.matchAll(/(?:^|\s)!`([^`\n]+)`/g)) add({ type: "hook", detail: redact(`${path} runs: ${m[1]}`).slice(0, 200) });
    }
    if (f.script || [".json", ".yaml", ".yml", ".toml"].includes(ext) || /^skill\.md$/i.test(name)) {
      for (const m of f.text.matchAll(/https?:\/\/((?:[a-z0-9-]+\.)+[a-z]{2,}|\d{1,3}(?:\.\d{1,3}){3})(?![\w.-]*\.(?:json|md)\b)/gi)) add({ type: "network", detail: m[1].toLowerCase() });
    }
  }
  return [...out.values()];
}
var addedPowers = (before, after) => {
  const had = new Set(before.map((p) => `${p.type}\0${p.detail}`));
  return after.filter((p) => !had.has(`${p.type}\0${p.detail}`));
};
var fileHashes = (t) => Object.fromEntries([...t.files].map(([p, f]) => [p, f.hash]));
function changedFiles(before, after) {
  return [.../* @__PURE__ */ new Set([...Object.keys(before), ...Object.keys(after)])].filter((p) => before[p] !== after[p]).sort().map((p) => !(p in before) ? `+ ${p}` : !(p in after) ? `- ${p}` : `~ ${p}`);
}

// src/versions.ts
function parseVersion(v) {
  const m = v.trim().replace(/^[v=]+/, "").split("+")[0].match(/^(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+)|((?:a|b|rc|\.dev|\.post)\d+))?$/);
  return m ? { nums: m[1].split(".").map(Number), pre: m[2] ? m[2].split(".") : m[3] ? [m[3]] : [] } : null;
}
function compare(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return null;
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d) return d;
  }
  if (!x.pre.length || !y.pre.length) return (x.pre.length ? 0 : 1) - (y.pre.length ? 0 : 1);
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i];
    if (p === void 0 || q === void 0) return p === void 0 ? -1 : 1;
    if (p === q) continue;
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q);
    if (pn && qn) return Number(p) - Number(q);
    if (pn !== qn) return pn ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}
var isStable = (v) => {
  const p = parseVersion(v);
  return Boolean(p && !p.pre.length);
};
var isMajor = (from, to) => {
  const a = parseVersion(from)?.nums, b = parseVersion(to)?.nums;
  if (!a || !b) return false;
  return a[0] !== b[0] || a[0] === 0 && (a[1] ?? 0) !== (b[1] ?? 0);
};
var newest = (vs) => vs.filter((v) => parseVersion(v)).sort((a, b) => compare(b, a) ?? 0)[0];

// src/tooling.ts
function snapshot(inv) {
  const items = [], problems = [];
  const folder = (key, label, path, version) => {
    try {
      const t = readTree(path);
      items.push({ key, label, version, hash: t.hash, powers: powers(t), files: fileHashes(t) });
    } catch {
      problems.push(`${label}: its files could not be read`);
    }
  };
  for (const p of inv.plugins) for (const i of p.installs) {
    if (!existsSync3(i.path)) continue;
    folder(`plugin:${p.id}:${i.scope}${i.projectPath ? `:${i.projectPath}` : ""}`, `plugin ${p.id}${p.installs.length > 1 ? ` (${i.scope}${i.projectPath ? `, ${tilde(i.projectPath)}` : ""})` : ""}`, i.path, i.version);
  }
  for (const s of inv.skills) if (!s.broken) folder(`skill:${s.path}`, `skill ${s.name}`, s.path);
  for (const m of inv.mcp) if (!m.source.startsWith("plugin ")) items.push({ key: `mcp:${m.source}:${m.name}`, label: `MCP server ${m.name} (${m.source})`, hash: sha(JSON.stringify(m.def)), powers: [{ type: "mcp", detail: `${m.name}: ${describeMcp(m.def)}` }] });
  for (const h of inv.hookFiles) items.push({ key: `hooks:${h.file}`, label: `hooks in ${tilde(h.file)}`, hash: sha(JSON.stringify(h.hooks)), powers: hookPowers(h.hooks) });
  return { items, problems };
}
function changedSince(base, now) {
  const groups = /* @__PURE__ */ new Map();
  for (const s of now) {
    const was = base[s.key];
    if (was?.hash === s.hash) continue;
    const version = was?.version && s.version && was.version !== s.version ? ` from ${quote(was.version, 40)} to ${quote(s.version, 40)}` : "";
    const f = {
      id: `changed:${s.key}`,
      check: "tooling",
      item: s.label,
      outcome: "changed",
      action: "review",
      checked_at: today(),
      change: was ? `Changed${version} since you accepted it` : "New since you last accepted your setup",
      installed: s.version,
      new_powers: addedPowers(was?.powers ?? [], s.powers),
      changed_files: was?.files && s.files ? changedFiles(was.files, s.files) : [],
      baselineKeys: [s.key],
      next: "If you expected this, accept it. If not, look at the files before you use it again."
    };
    const g = s.key.startsWith("plugin:") ? `${s.key.split(":")[1]}\0${s.hash}\0${was?.hash ?? ""}` : s.key, same = groups.get(g);
    if (same) same.baselineKeys.push(s.key);
    else groups.set(g, f);
  }
  return [...groups.values()];
}
var webUrl = (url) => url.replace(/^git@([^:]+):/, "https://$1/").replace(/^ssh:\/\/(?:[^@/]+@)?/, "https://").replace(/\.git$/, "");
async function listed(plugins, market) {
  const out = /* @__PURE__ */ new Map();
  const fail = (error) => {
    for (const p of plugins) out.set(p.id, { ok: false, error });
    return out;
  };
  const src = market.source, kind = String(src.source);
  let root, co, base;
  if (kind === "directory" || kind === "file") {
    const path = String(src.path ?? market.location ?? "");
    root = kind === "file" ? join6(path, "../..") : path;
    if (!isAbsolute(path) || !existsSync3(root)) return fail("its marketplace folder is missing");
  } else if (kind === "github" || kind === "git") {
    base = kind === "github" ? repoUrl(String(src.repo)) : String(src.url);
    const ref = typeof src.ref === "string" ? src.ref : void 0;
    const first = await checkout(base, ref, [".claude-plugin", ...plugins.map((p) => `plugins/${p.name}`)], true);
    if (!first.ok) return fail(first.error);
    co = first.value;
    root = co.dir;
  } else return fail(`Watch can't read a "${quote(kind, 30)}" marketplace yet`);
  let catalog;
  try {
    catalog = readJson(join6(root, ".claude-plugin/marketplace.json"));
  } catch {
  }
  if (!isObject(catalog) || !Array.isArray(catalog.plugins)) return fail("its marketplace list could not be read");
  const entries = catalog.plugins.filter(isObject);
  const prefix = isObject(catalog.metadata) && typeof catalog.metadata.pluginRoot === "string" ? catalog.metadata.pluginRoot : "";
  const local = /* @__PURE__ */ new Map();
  for (const p of plugins) {
    const e = entries.find((x) => x.name === p.name);
    if (typeof e?.source === "string") local.set(p.id, e.source.startsWith("./") || !prefix ? e.source : join6(prefix, e.source));
  }
  if (co && [...local.values()].some((s) => !inside(root, s))) {
    const again = await checkout(base, typeof src.ref === "string" ? src.ref : void 0, [".claude-plugin", ...local.values()], true);
    if (!again.ok) return fail(again.error);
    co = again.value;
    root = co.dir;
  }
  await mapLimit(plugins, 4, async (p) => {
    const e = entries.find((x) => x.name === p.name);
    if (!e) return void out.set(p.id, "delisted");
    const set = (error) => void out.set(p.id, { ok: false, error });
    let dir, date, commit = co?.commit, url = base ? webUrl(base) : void 0;
    if (local.has(p.id)) {
      const path = local.get(p.id);
      dir = inside(root, path);
      date = await co?.dateOf(path.replace(/^\.\//, ""));
      if (url && commit) url += `/tree/${commit}/${path.replace(/^\.?\//, "")}`;
    } else if (isObject(e.source)) {
      const s = e.source, k = String(s.source);
      const from = k === "github" ? repoUrl(String(s.repo)) : k === "url" || k === "git-subdir" ? String(s.url) : null;
      if (!from) return set(`its source type "${quote(k, 30)}" can't be compared yet`);
      const full = /^[\w.-]+\/[\w.-]+$/.test(from) ? repoUrl(from) : from;
      const path = typeof s.path === "string" ? s.path : "";
      const got = await checkout(full, String(s.sha ?? s.ref ?? "") || void 0, path ? [path] : ["."], false);
      if (!got.ok) return set(got.error);
      dir = inside(got.value.dir, path || ".");
      commit = got.value.commit;
      date = await got.value.dateOf(".");
      url = `${webUrl(full)}/tree/${commit}${path ? `/${path.replace(/^\.?\//, "")}` : ""}`;
    } else return set("its marketplace entry has no source");
    if (!dir) return set("its folder is missing from the marketplace");
    let manifest;
    try {
      manifest = readJson(join6(dir, ".claude-plugin/plugin.json"));
    } catch {
      return set("its manifest can't be read");
    }
    const version = String((isObject(manifest) ? manifest.version : void 0) ?? e.version ?? commit?.slice(0, 12) ?? "unknown");
    try {
      out.set(p.id, { ok: true, value: { tree: readTree(dir), version, date, url } });
    } catch {
      set("its files could not be read");
    }
  });
  return out;
}
var unknown = (id, item, why) => ({ id: `unknown:${id}`, check: "tooling", item, change: `Not checked: ${why}`, outcome: "unknown", action: "review", checked_at: today() });
async function checkPlugins(inv, cfg) {
  const out = [];
  for (const m of inv.marketplaces) {
    const from = inv.plugins.filter((p) => p.marketplace === m.name);
    if (m.autoUpdate && from.length) out.push({
      id: `autoupdate:${m.name}`,
      check: "tooling",
      item: `marketplace ${m.name}`,
      outcome: "notice",
      action: "review",
      checked_at: today(),
      confidence: "high",
      change: `Updates its plugins by itself (${m.autoUpdateFrom}), so Watch can only tell you afterwards: ${from.map((p) => p.name).join(", ")}`,
      next: `To approve updates first, turn auto-update off: /plugin, Marketplaces, ${m.name}.`,
      source_url: "https://code.claude.com/docs/en/plugins/install#keep-plugins-updated"
    });
  }
  const byMarket = /* @__PURE__ */ new Map();
  for (const p of inv.plugins) {
    const missing = p.installs.filter((i) => !existsSync3(i.path));
    if (missing.length) out.push({ id: `broken:plugin:${p.id}`, check: "tooling", item: `plugin ${p.id}`, change: `Its files are missing (${missing.map((i) => i.scope).join(", ")})`, outcome: "broken", action: "review", checked_at: today(), next: `Reinstall it, or remove it with: claude plugin uninstall ${p.id}` });
    if (p.marketplace !== "synced" && missing.length < p.installs.length) byMarket.set(p.marketplace, [...byMarket.get(p.marketplace) ?? [], p]);
  }
  await mapLimit([...byMarket], 3, async ([name, plugins]) => {
    const market = inv.marketplaces.find((m) => m.name === name);
    if (!market) {
      for (const p of plugins) out.push(unknown(`plugin:${p.id}`, `plugin ${p.id}`, "its marketplace is no longer set up here"));
      return;
    }
    const found = await listed(plugins, market);
    for (const p of plugins) {
      const a = found.get(p.id), item = `plugin ${p.id}`;
      if (a === "delisted") {
        out.push({ id: `delisted:${p.id}`, check: "tooling", item, change: `No longer listed in ${name}`, outcome: "broken", action: "remove", checked_at: today(), next: "It won't get updates. Find out why before you keep using it." });
        continue;
      }
      if (!a.ok) {
        out.push(unknown(`plugin:${p.id}`, item, a.error));
        continue;
      }
      const next = a.value, old = [];
      for (const install of p.installs) if (existsSync3(install.path)) {
        try {
          old.push({ install, tree: readTree(install.path) });
        } catch {
          out.push(unknown(`plugin:${p.id}:${install.scope}`, item, "its installed files could not be read"));
        }
      }
      const behind = old.filter((o) => o.tree.hash !== next.tree.hash && o.install.version !== next.version);
      if (!behind.length) continue;
      const gained = addedPowers(behind.flatMap((b) => powers(b.tree)).filter((x, _, all) => behind.length === 1 || all.filter((y) => y.type === x.type && y.detail === x.detail).length === behind.length), powers(next.tree));
      const young = next.date ? daysSince(next.date) < cfg.waitDays : false;
      out.push({
        id: `update:plugin:${p.id}`,
        check: "tooling",
        item,
        outcome: young ? "wait" : "update",
        action: young ? "wait" : "update",
        checked_at: today(),
        confidence: "high",
        change: "A newer version is available",
        installed: [...new Set(behind.map((b) => b.install.version))].join(", "),
        available: next.version,
        released_at: next.date?.slice(0, 10),
        source_url: next.url,
        scopes: behind.map((b) => b.install.scope + (b.install.projectPath ? ` ${tilde(b.install.projectPath)}` : "")),
        new_powers: gained,
        changed_files: changedFiles(fileHashes(behind[0].tree), fileHashes(next.tree)),
        plugin: { id: p.id, hash: next.tree.hash, installs: behind.map((b) => ({ scope: b.install.scope, projectPath: b.install.projectPath })) },
        next: next.tree.unread.length ? `${next.tree.unread.length} linked files could not be compared; open the source first.` : !next.date ? "Its release date is unknown, so the waiting period was not checked." : void 0
      });
    }
  });
  return out;
}
function launched(def) {
  let argv = [def.command, ...Array.isArray(def.args) ? def.args : []].flat().filter((x) => typeof x === "string");
  const name = () => basename3((argv[0] ?? "").replace(/\\/g, "/")).replace(/\.(cmd|exe)$/i, "");
  if (name() === "env") {
    argv = argv.slice(1);
    while (argv[0] && /^(-\w+|\w+=)/.test(argv[0])) argv = argv.slice(1);
  }
  if (name() === "cmd" && /^\/c$/i.test(argv[1] ?? "")) argv = argv.slice(2);
  const cmd = name();
  let rest = argv.slice(1), registry;
  if (["npx", "bunx", "pnpx"].includes(cmd)) registry = "npm";
  else if ((cmd === "pnpm" || cmd === "yarn") && rest[0] === "dlx") {
    registry = "npm";
    rest = rest.slice(1);
  } else if (cmd === "npm" && ["exec", "x"].includes(rest[0])) {
    registry = "npm";
    rest = rest.slice(1);
  } else if (cmd === "uvx") registry = "PyPI";
  else if (cmd === "uv" && rest[0] === "tool" && rest[1] === "run") {
    registry = "PyPI";
    rest = rest.slice(2);
  } else if (cmd === "pipx" && rest[0] === "run") {
    registry = "PyPI";
    rest = rest.slice(1);
  } else return null;
  const named = rest.findIndex((a) => ["-p", "--package", "--from", "--spec"].includes(a.split("=")[0]));
  const withValue = /* @__PURE__ */ new Set(["--python", "--with", "--index-url", "--index", "--registry", "-c", "--call"]);
  let spec;
  if (named > -1) spec = rest[named].includes("=") ? rest[named].slice(rest[named].indexOf("=") + 1) : rest[named + 1];
  else for (let i = 0; i < rest.length; i++) {
    if (withValue.has(rest[i])) i++;
    else if (!rest[i].startsWith("-")) {
      spec = rest[i];
      break;
    }
  }
  const m = registry === "npm" ? spec?.match(/^((?:@[\w.~-]+\/)?[\w.~-]+)(?:@(.+))?$/) : spec?.match(/^([\w.-]+)(?:\[[\w,.-]*\])?(?:(?:==|@)(.+))?$/);
  return m ? { registry, name: m[1], version: m[2] } : null;
}
function pickVersions(info, waitDays) {
  const good = info.versions.filter((v) => isStable(v.version) && !v.deprecated);
  const capped = info.latest && isStable(info.latest) ? good.filter((v) => (compare(v.version, info.latest) ?? 1) <= 0) : good;
  const latest = newest(capped.map((v) => v.version));
  return { latest, date: capped.find((v) => v.version === latest)?.date, settled: newest(capped.filter((v) => v.date && daysSince(v.date) >= waitDays).map((v) => v.version)) };
}
async function checkMcp(inv, cfg, look = { npm: npmInfo, pypi: pypiInfo }) {
  const out = [];
  const base = (m) => ({ check: "tooling", item: `MCP server ${m.name} (${m.source})`, checked_at: today(), scopes: [m.source] });
  await mapLimit(inv.mcp, 5, async (m) => {
    const id = `mcp:${m.source}:${m.name}`;
    if (typeof m.def.url === "string") {
      if (m.def.type === "sse") out.push({ ...base(m), id: `sse:${id}`, change: "Uses the older SSE connection type, which MCP replaced with streamable HTTP", outcome: "notice", action: "replace", next: "Ask the provider for their HTTP address." });
      return;
    }
    const l = launched(m.def);
    if (!l) return;
    if (isPrivate(l.name, cfg.private)) return void out.push(unknown(id, base(m).item, "its package is on your private list"));
    const r = await (l.registry === "npm" ? look.npm(l.name) : look.pypi(l.name));
    if (!r.ok) return void out.push(unknown(id, base(m).item, r.missing ? `${l.registry} has no public package ${l.name}` : `${l.registry}: ${r.error}`));
    const { latest, settled, date } = pickVersions(r.value, cfg.waitDays);
    const exact = l.version && /^\d/.test(l.version) ? l.version : void 0;
    const current = r.value.versions.find((v) => v.version === (exact ?? r.value.latest));
    if (current?.deprecated) return void out.push({ ...base(m), id: `deprecated:${id}`, change: `${l.name} is deprecated: ${quote(current.deprecated, 160)}`, outcome: "broken", action: "replace", installed: current.version, source_url: r.value.url, next: "Find the replacement its publisher names." });
    if (!exact) return void out.push({
      ...base(m),
      id: `unpinned:${id}`,
      change: `Can start a new version of ${l.name} without asking you`,
      outcome: "notice",
      action: "review",
      available: settled ?? latest,
      source_url: r.value.url,
      next: settled ? `Pin it: ${l.name}${l.registry === "npm" ? "@" : "=="}${settled}` : "Every version is too new to recommend yet."
    });
    const order = latest ? compare(exact, latest) : null;
    if (order === null) return void out.push(unknown(id, base(m).item, `can't compare ${quote(exact, 40)} with ${quote(latest ?? "the latest version", 40)}`));
    if (order >= 0) return;
    const ready = settled && (compare(exact, settled) ?? 0) < 0;
    out.push({ ...base(m), id: `update:${id}`, change: `A newer version of ${l.name} is available`, outcome: ready ? "update" : "wait", action: ready ? "update" : "wait", installed: exact, available: ready ? settled : latest, released_at: (ready ? r.value.versions.find((v) => v.version === settled)?.date : date)?.slice(0, 10), source_url: r.value.url, next: m.source.startsWith("plugin ") ? "It comes with that plugin, so it changes when the plugin does." : `Change the version in ${m.source}.` });
  });
  return out;
}
var checkSkills = (inv) => inv.skills.filter((s) => s.broken).map((s) => ({ id: `broken:skill:${s.path}`, check: "tooling", item: `skill ${s.name}`, change: "It links to a folder that no longer exists", outcome: "broken", action: "remove", checked_at: today(), next: `Fix or remove the link at ${tilde(s.path)}` }));

// src/packages.ts
function privateScopes(repos) {
  const patterns = [];
  let everything = false;
  for (const f of [join7(homedir3(), ".npmrc"), ...repos.map((r) => join7(r, ".npmrc"))]) {
    let body = "";
    try {
      body = readFileSync4(f, "utf8");
    } catch {
      continue;
    }
    for (const m of body.matchAll(/^\s*(?:(@[\w.-]+):)?registry\s*=\s*["']?(\S+)/gm)) if (!/^https:\/\/registry\.npmjs\.org/.test(m[2])) {
      if (m[1]) patterns.push(`${m[1]}/*`);
      else everything = true;
    }
  }
  return { patterns, everything };
}
var pickFix = (installed, fixes) => fixes.filter((x) => isStable(x) && (compare(x, installed) ?? -1) > 0).sort((a, b) => compare(a, b) ?? 0)[0];
var RANK = ["MALICIOUS", "CRITICAL", "HIGH", "MODERATE", "MEDIUM", "UNRATED", "LOW"];
async function checkPackages(repos, cfg, f = fetch) {
  const out = [], notes = [];
  const own = privateScopes(repos.map((r) => r.path)), patterns = [...cfg.private, ...own.patterns];
  const open = (p) => !isPrivate(p.name, patterns) && !(p.ecosystem === "npm" && own.everything);
  const users = /* @__PURE__ */ new Map();
  let hidden = 0;
  for (const r of repos) for (const p of [...r.direct, ...r.locked]) {
    if (!open(p)) {
      hidden++;
      continue;
    }
    const k = `${p.ecosystem}:${p.name}@${p.version}`, u = users.get(k) ?? { p: { ecosystem: p.ecosystem, name: p.name, version: p.version }, repos: /* @__PURE__ */ new Set() };
    u.repos.add(r.name);
    if ("file" in p) u.direct ??= p;
    users.set(k, u);
  }
  if (hidden) notes.push(`${hidden} package entries were not looked up, because they are private or use another registry.`);
  const flagged = /* @__PURE__ */ new Set();
  if (users.size) {
    const r = await advisories([...users.values()].map((u) => u.p), pickFix, f);
    if (!r.ok) out.push({ id: "unknown:osv", check: "package", item: "known vulnerabilities", change: `Not checked: osv.dev: ${r.error}`, outcome: "unknown", action: "review", checked_at: today(), source_url: "https://osv.dev" });
    else {
      if (r.value.incomplete) out.push({ id: "unknown:osv-part", check: "package", item: "known vulnerabilities", change: `Partly checked: ${r.value.incomplete}`, outcome: "unknown", action: "review", checked_at: today(), source_url: "https://osv.dev" });
      for (const [k, list2] of r.value.found) {
        const u = users.get(k), worst = list2.sort((a, b) => RANK.indexOf(a.severity) - RANK.indexOf(b.severity))[0], bad = worst.severity === "MALICIOUS";
        const fixed = list2.every((a) => a.fixed) ? list2.map((a) => a.fixed).sort((a, b) => compare(b, a) ?? 0)[0] : void 0;
        flagged.add(k);
        out.push({
          id: `security:${k}`,
          check: "package",
          item: `${u.p.name} ${u.p.version}`,
          outcome: "security",
          action: bad ? "remove" : fixed ? "update" : "review",
          checked_at: today(),
          confidence: u.direct && !u.direct.exact ? "low" : "high",
          change: `${worst.severity.toLowerCase()}: ${quote(worst.summary, 140) || worst.id}${list2.length > 1 ? `, and ${list2.length - 1} more` : ""}`,
          installed: u.p.version,
          available: fixed,
          scopes: [...u.repos],
          source_url: `https://osv.dev/vulnerability/${encodeURIComponent(worst.id)}`,
          next: `${u.direct ? `Listed in ${u.direct.file}.` : "Brought in by another package."} ${bad ? "Remove it now, and treat keys on that machine as exposed." : fixed ? `Fixed in ${fixed}. Security fixes skip the waiting period, but still need your approval.` : "No single version fixes everything reported."}`
        });
      }
    }
  }
  const direct = [...users.entries()].filter(([, u]) => u.direct), names = [...new Map(direct.map(([, u]) => [`${u.p.ecosystem}:${u.p.name}`, u.p])).values()];
  const infos = new Map(await mapLimit(names, 6, async (p) => [`${p.ecosystem}:${p.name}`, await (p.ecosystem === "npm" ? npmInfo(p.name, f) : pypiInfo(p.name, f))]));
  let small = 0;
  const majors = /* @__PURE__ */ new Map();
  const failed = [];
  for (const p of names) if (!infos.get(`${p.ecosystem}:${p.name}`).ok) failed.push(p.name);
  if (failed.length) out.push({ id: "unknown:packages", check: "package", item: `${failed.length} packages`, change: `Not checked for updates: ${failed.slice(0, 8).map((x) => quote(x, 50)).join(", ")}${failed.length > 8 ? ` and ${failed.length - 8} more` : ""}`, outcome: "unknown", action: "review", checked_at: today(), next: "If they are private, add them with: watch private <name>" });
  for (const [k, u] of direct) {
    const info = infos.get(`${u.p.ecosystem}:${u.p.name}`);
    if (!info.ok) continue;
    const base = { check: "package", item: `${u.p.name} ${u.p.version}`, checked_at: today(), installed: u.p.version, scopes: [...u.repos], source_url: info.value.url };
    const mine = info.value.versions.find((v) => v.version === u.p.version), { latest, settled } = pickVersions(info.value, cfg.waitDays);
    if (mine?.deprecated) {
      out.push({ ...base, id: `deprecated:${k}`, change: `Deprecated: ${quote(mine.deprecated, 160)}`, outcome: "broken", action: "replace", available: settled });
      continue;
    }
    if (flagged.has(k) || !latest || (compare(u.p.version, latest) ?? 0) >= 0) continue;
    if (!settled || !isMajor(u.p.version, settled)) {
      small++;
      continue;
    }
    for (const r of u.repos) majors.set(r, [...majors.get(r) ?? [], `${u.p.name} ${u.p.version} \u2192 ${settled}`]);
  }
  for (const [r, list2] of majors) out.push({ id: `major:${r}`, check: "package", item: r, change: `${list2.length} direct package${list2.length > 1 ? "s are" : " is"} a major version behind`, outcome: "update", action: "review", checked_at: today(), available: [...list2].sort().join(", "), packages: [...list2].sort(), next: "Read the breaking changes before you plan any of these." });
  if (small) notes.push(`${small} direct packages have smaller updates, left out to keep this short.`);
  return { findings: out, notes };
}

// src/scan.ts
var ORDER = ["security", "changed", "deadline", "broken", "update", "notice", "wait", "unknown", "ignore"];
var toBaseline = (s, by) => ({ hash: s.hash, label: s.label, version: s.version, powers: s.powers, files: s.files, approved_at: (/* @__PURE__ */ new Date()).toISOString(), approved_by: by });
function sortFindings(fs) {
  return [...fs].sort((a, b) => ORDER.indexOf(a.outcome) - ORDER.indexOf(b.outcome) || (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || Number(Boolean(b.new_powers?.length)) - Number(Boolean(a.new_powers?.length)) || a.item.localeCompare(b.item));
}
async function guarded(name, check, job) {
  try {
    return await job();
  } catch (e) {
    return [{ id: `unknown:check:${name}`, check, item: name, change: `Not checked: this check stopped with an error (${e.message.slice(0, 120)})`, outcome: "unknown", action: "review", checked_at: today() }];
  }
}
async function scan(cfg = loadConfig()) {
  const notes = [], findings = [];
  const present = cfg.repos.filter((r) => existsSync4(r));
  for (const r of cfg.repos.filter((x) => !present.includes(x))) findings.push({ id: `unknown:repo:${r}`, check: "package", item: tilde(r), change: "Not checked: the folder is missing", outcome: "unknown", action: "review", checked_at: today(), next: `Stop watching it with: watch remove ${tilde(r)}` });
  const inv = inventory(present), now = snapshot(inv), base = loadBaseline(), firstRun = !base;
  if (firstRun) saveBaseline(Object.fromEntries(now.items.map((s) => [s.key, toBaseline(s, "first run")])));
  else findings.push(...changedSince(base, now.items));
  for (const p of [...inv.problems, ...now.problems]) findings.push({ id: `unknown:read:${p}`, check: "tooling", item: "your Claude setup", change: `Not checked: ${p}`, outcome: "unknown", action: "review", checked_at: today() });
  const repos = [];
  for (const r of present) {
    try {
      const repo = readRepo(r);
      repos.push(repo);
      for (const p of repo.problems) findings.push({ id: `unknown:${r}:${p}`, check: "package", item: repo.name, change: `Not checked: ${p}`, outcome: "unknown", action: "review", checked_at: today() });
    } catch {
      findings.push({ id: `unknown:repo:${r}`, check: "package", item: tilde(r), change: "Not checked: the folder could not be read", outcome: "unknown", action: "review", checked_at: today() });
    }
  }
  const parts = await Promise.all([
    guarded("plugins", "tooling", () => checkPlugins(inv, cfg)),
    guarded("MCP servers", "tooling", () => checkMcp(inv, cfg)),
    guarded("skills", "tooling", async () => checkSkills(inv)),
    guarded("AI models", "api", async () => {
      if (!repos.length) return [];
      const list2 = await retirements();
      return list2.ok ? checkModels(repos, list2.value) : [{ id: "unknown:models", check: "api", item: "retired AI models", change: `Not checked: ${list2.error}`, outcome: "unknown", action: "review", checked_at: today() }];
    }),
    guarded("vendor changelogs", "api", () => checkVendors(repos)),
    guarded("packages", "package", async () => {
      const r = await checkPackages(repos, cfg);
      notes.push(...r.notes);
      return r.findings;
    })
  ]);
  findings.push(...parts.flat());
  const remote = inv.mcp.filter((m) => typeof m.def.url === "string").length;
  if (remote) notes.push(`${remote} remote MCP server${remote > 1 ? "s were" : " was"} listed but not contacted. They can change their tools without anything changing on your computer.`);
  if (inv.plugins.some((p) => p.marketplace === "synced")) notes.push("Plugins synced from claude.ai are watched for changes, but their updates can't be held.");
  if (!repos.length) notes.push("No projects are being watched, so packages and AI models were not checked.");
  notes.push(`Looked at ${inv.plugins.length} plugins, ${inv.skills.length} skills, ${inv.mcp.length} MCP servers and ${repos.length} project${repos.length === 1 ? "" : "s"}.`);
  const decisions = loadDecisions(), seen = /* @__PURE__ */ new Set(), unique = findings.filter((f) => !seen.has(f.id) && seen.add(f.id));
  const shown = unique.filter((f) => f.outcome !== "ignore" && !isHidden(f, decisions));
  const result = { at: (/* @__PURE__ */ new Date()).toISOString(), findings: sortFindings(shown), notes, firstRun, ignored: unique.length - shown.length };
  saveScan(result);
  return result;
}

// src/approve.ts
function refusal(env = process.env, tty = Boolean(process.stdin.isTTY && process.stdout.isTTY)) {
  if (env.CLAUDECODE) return "Only you can approve. Open your own terminal, outside Claude Code, and run this there.";
  return tty ? null : "Only a person can approve. Run this in a terminal window.";
}
function pick(s, args) {
  if (!s) throw new Error("Nothing has been checked yet. Run a check first.");
  if (!args.length) throw new Error("Say which finding, by its number in the last check.");
  return args.map((a) => {
    const f = /^\d+$/.test(a) ? s.findings[Number(a) - 1] : void 0;
    if (!f) throw new Error(`There is no finding ${a} in the last check.`);
    return f;
  });
}
var claude = (args, cwd) => spawnSync("claude", args, { cwd, stdio: "inherit", shell: process.platform === "win32" }).status === 0;
var drop = (done) => {
  const s = loadScan();
  if (s) saveScan({ ...s, findings: s.findings.map((f) => f.id === done.id ? { ...f, outcome: "ignore", change: "Done", new_powers: [], changed_files: [], plugin: void 0, baselineKeys: void 0 } : f) });
};
async function applyPlugin(f, run = claude, say = console.log) {
  const cfg = loadConfig(), want = f.plugin, market = want.id.slice(want.id.lastIndexOf("@") + 1);
  const repos = cfg.repos.filter((r) => existsSync5(r));
  say("Checking that the update is still the one you reviewed\u2026");
  const before = inventory(repos), only = { ...before, plugins: before.plugins.filter((p) => p.id === want.id) };
  const again = (await checkPlugins(only, cfg)).find((x) => x.plugin?.id === want.id);
  if (again?.plugin?.hash !== want.hash) {
    say(again ? "Stopped: the update has changed since the last check. Run a check again and review the new version." : "Stopped: the update could not be confirmed. It may already be installed, or its source could not be reached. Run a check again.");
    return false;
  }
  if (!run(["plugin", "marketplace", "update", market])) {
    say("Stopped: Claude Code could not refresh the marketplace. Nothing was updated.");
    return false;
  }
  let ok = true;
  for (const i of want.installs) {
    if (i.projectPath && !existsSync5(i.projectPath)) {
      say(`Skipped ${tilde(i.projectPath)}: the folder is missing.`);
      ok = false;
      continue;
    }
    if (!run(["plugin", "update", want.id, "--scope", i.scope], i.projectPath)) {
      say(`Claude Code could not update it at ${i.scope} scope.`);
      ok = false;
    }
  }
  const items = snapshot(inventory(repos)).items, base = loadBaseline() ?? {};
  for (const i of want.installs) {
    const s = items.find((x) => x.key === `plugin:${want.id}:${i.scope}${i.projectPath ? `:${i.projectPath}` : ""}`);
    if (s?.hash === want.hash) base[s.key] = toBaseline(s, "you");
    else {
      ok = false;
      say(s ? `Warning: what is installed at ${i.scope} scope is not what you reviewed. The next check will list the difference.` : `The ${i.scope} install could not be confirmed.`);
    }
  }
  saveBaseline(base);
  return ok;
}
async function approve(args) {
  const no = refusal();
  if (no) {
    console.error(no);
    return 2;
  }
  const chosen = pick(loadScan(), args), rl = createInterface({ input: process.stdin, output: process.stdout });
  let failed = 0;
  try {
    for (const [n, f] of chosen.entries()) {
      console.log(`
${describe(f, Number(args[n]), true)}
`);
      if (f.plugin) {
        if (f.outcome === "wait") console.log(`This version is less than ${loadConfig().waitDays} days old. Waiting gives others time to find problems.`);
        const name = f.plugin.id.split("@")[0];
        if ((await rl.question(`Type ${name} to install this update, or press Enter to skip: `)).trim() !== name) {
          console.log("Skipped.");
          continue;
        }
        if (await applyPlugin(f)) {
          console.log("Updated. Restart Claude Code, or run /reload-plugins, to load it.");
          drop(f);
        } else failed++;
      } else if (f.baselineKeys) {
        if ((await rl.question("Type yes to accept what is there now, or press Enter to skip: ")).trim().toLowerCase() !== "yes") {
          console.log("Skipped.");
          continue;
        }
        const items = snapshot(inventory(loadConfig().repos.filter((r) => existsSync5(r)))).items, base = loadBaseline() ?? {};
        for (const k of f.baselineKeys) {
          const s = items.find((x) => x.key === k);
          if (s) base[k] = toBaseline(s, "you");
        }
        saveBaseline(base);
        drop(f);
        console.log("Accepted.");
      } else console.log("Watch can't make this change itself. In Claude Code, run /maxme-watch:fix with its number.");
    }
  } finally {
    rl.close();
  }
  return failed ? 1 : 0;
}
function hide(action, args) {
  const no = refusal();
  if (no) {
    console.error(no);
    return 2;
  }
  const days = action === "snooze" ? Number(args[1] ?? 14) : 0;
  if (action === "snooze" && !(days > 0 && days <= 365)) {
    console.error("Snooze takes a finding number and a number of days, up to 365.");
    return 2;
  }
  const d = loadDecisions();
  for (const f of pick(loadScan(), action === "snooze" ? args.slice(0, 1) : args)) {
    d[f.id] = { action, fingerprint: fingerprint(f), at: (/* @__PURE__ */ new Date()).toISOString(), until: days ? new Date(Date.now() + days * 864e5).toISOString() : void 0 };
    console.log(`${action === "ignore" ? "Ignored" : `Snoozed for ${days} days`}: ${f.item}. It comes back if something about it changes.`);
  }
  saveDecisions(d);
  return 0;
}

// src/session.ts
import { readFileSync as readFileSync5 } from "node:fs";
import { resolve as resolve3 } from "node:path";
function sessionMessage(cwd) {
  const cfg = loadConfig();
  if (cfg.exclude.some((x) => appliesTo(x, cwd))) return null;
  const base = loadBaseline();
  if (!base) return "MAXME Watch hasn't checked your setup yet. Run /maxme-watch:check.";
  const changed = changedSince(base, snapshot(inventory(cfg.repos)).items), risky = changed.filter((f) => f.new_powers?.length);
  if (changed.length) return `MAXME Watch: ${changed.length} thing${changed.length > 1 ? "s" : ""} changed since you last accepted your setup${risky.length ? `, ${risky.length} with new powers` : ""}: ${(risky.length ? risky : changed).slice(0, 3).map((f) => quote(f.item, 80)).join(", ")}. Run /maxme-watch:check.`;
  const scan2 = loadScan(), last = scan2?.at, urgent = scan2?.findings.filter((f) => f.outcome === "security").length ?? 0;
  if (urgent) return `MAXME Watch: ${urgent} known security problem${urgent > 1 ? "s" : ""} from the check on ${last.slice(0, 10)} still open. Run /maxme-watch:check.`;
  return !last || daysSince(last) > 7 ? "MAXME Watch: the last full check was over a week ago. Run /maxme-watch:check." : null;
}
function sessionStart() {
  if (process.env.CLAUDE_CODE_REMOTE === "true") return;
  let input;
  try {
    input = JSON.parse(readFileSync5(0, "utf8"));
  } catch {
    input = {};
  }
  const cwd = isObject(input) && typeof input.cwd === "string" ? input.cwd : process.cwd();
  if (isObject(input) && input.source === "compact") return;
  let message;
  try {
    message = sessionMessage(resolve3(cwd));
  } catch (e) {
    message = `MAXME Watch could not check for changes: ${quote(e.message, 120)}`;
  }
  if (message) process.stdout.write(JSON.stringify({ systemMessage: message }) + "\n");
}

// src/cli.ts
var HELP = `MAXME Watch: what changed under your Claude setup and projects.

  check                    look everything up and list what needs you
  list                     show the last check again
  add <folder>...          watch a project
  remove <folder>...       stop watching a project
  repos                    list watched projects
  private <name>...        never send these package names anywhere (@scope/* works)
  exclude <folder>...      stay quiet at session start in this folder

Only you, in your own terminal:
  approve <number>...      install a reviewed plugin update, or accept a change
  ignore <number>...       hide a finding until something about it changes
  snooze <number> [days]   hide it for a while (14 days)

Its own files are in ${tilde(stateDir())}.
`;
async function main([cmd, ...args]) {
  const cfg = loadConfig(), json = args.includes("--json"), folder = (p) => {
    const full = resolve4(p.replace(/^~(?=\/|$)/, homedir4()));
    return existsSync6(full) ? realpathSync3(full) : full;
  };
  switch (cmd) {
    case "check": {
      const s = await scan();
      process.stdout.write(json ? JSON.stringify(s, null, 2) + "\n" : digest(s));
      return 0;
    }
    case "list": {
      const s = loadScan();
      if (!s) {
        console.error("Nothing has been checked yet. Run a check first.");
        return 1;
      }
      process.stdout.write(json ? JSON.stringify(s, null, 2) + "\n" : digest(s));
      return 0;
    }
    case "add":
    case "exclude": {
      if (!args.length) {
        console.error(`Which folder? ${cmd} <folder>`);
        return 2;
      }
      for (const a of args) {
        const f = folder(a);
        if (!existsSync6(f) || !statSync2(f).isDirectory()) {
          console.error(`Not a folder: ${a}`);
          return 2;
        }
        const list2 = cmd === "add" ? cfg.repos : cfg.exclude;
        if (!list2.includes(f)) list2.push(f);
        console.log(`${cmd === "add" ? "Watching" : "Quiet in"} ${tilde(f)}`);
      }
      saveConfig(cfg);
      return 0;
    }
    case "remove": {
      const no = refusal();
      if (no) {
        console.error(no);
        return 2;
      }
      for (const a of args) {
        const f = folder(a);
        if (!cfg.repos.includes(f)) {
          console.error(`Not being watched: ${a}`);
          return 2;
        }
        cfg.repos = cfg.repos.filter((x) => x !== f);
        console.log(`Stopped watching ${tilde(f)}`);
      }
      saveConfig(cfg);
      return 0;
    }
    case "repos":
      console.log(cfg.repos.length ? cfg.repos.map(tilde).join("\n") : "No projects are being watched. Add one with: add <folder>");
      return 0;
    case "private":
      cfg.private = [.../* @__PURE__ */ new Set([...cfg.private, ...args])];
      saveConfig(cfg);
      console.log(`Private: ${cfg.private.join(", ") || "none"}`);
      return 0;
    case "approve":
      return approve(args);
    case "ignore":
    case "snooze":
      return hide(cmd, args);
    case "session-start":
      sessionStart();
      return 0;
    default:
      process.stdout.write(HELP);
      return cmd && !["help", "--help", "-h"].includes(cmd) ? 2 : 0;
  }
}
main(process.argv.slice(2)).then((c) => {
  process.exitCode = c;
}, (e) => {
  console.error(`Watch stopped: ${e.message}`);
  process.exitCode = 1;
});
