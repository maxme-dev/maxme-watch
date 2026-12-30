// src/cli.ts
import { spawnSync as spawnSync4 } from "node:child_process";
import { existsSync as existsSync16, realpathSync as realpathSync5, statSync as statSync8 } from "node:fs";
import { homedir as homedir10 } from "node:os";
import { resolve as resolve5 } from "node:path";

// src/net.ts
import { execFile } from "node:child_process";
import { existsSync, mkdirSync as mkdirSync2, rmSync } from "node:fs";
import { join as join2, resolve, sep } from "node:path";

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
function readJson(file3) {
  let text5;
  try {
    text5 = readFileSync(file3, "utf8");
  } catch (e) {
    if (e.code === "ENOENT" || e.code === "ENOTDIR") return void 0;
    throw e;
  }
  return JSON.parse(text5);
}
function writeJson(file3, data) {
  mkdirSync(dirname(file3), { recursive: true, mode: 448 });
  const tmp = `${file3}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { mode: 384 });
  renameSync(tmp, file3);
}
function quote(text5, max = 200) {
  const s = String(text5 ?? "").replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}]+/gu, " ").replace(/[`<>[\]*|]/g, "").replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "\u2026" : s;
}
function redact(text5) {
  return text5.replace(/(https?:\/\/)[^\s/@]+@/gi, "$1<hidden>@").replace(/([?&][^=\s&]+=)[^&\s"']+/g, "$1<hidden>").replace(/((?:key|token|secret|password|passwd|auth|bearer)[\w-]*["']?\s*[=: ]\s*["']?)[^\s"']{6,}/gi, "$1<hidden>").replace(/\b(?:sk|pk|ghp|gho|ghs|github_pat|xox[abp]|AKIA|sbp|vcp)[-_A-Za-z0-9]{12,}/g, "<hidden>");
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
  return {
    repos: strings(c.repos),
    private: strings(c.private),
    exclude: strings(c.exclude),
    sites: strings(c.sites),
    auto: strings(c.auto),
    daily: c.daily === true,
    ...isObject(c.log) && typeof c.log.repo === "string" && typeof c.log.name === "string" ? { log: { repo: c.log.repo, name: c.log.name } } : {},
    waitDays: typeof c.waitDays === "number" && c.waitDays >= 0 ? c.waitDays : 7,
    clouds: (Array.isArray(c.clouds) ? c.clouds : []).filter(isObject).filter((x) => (x.kind === "supabase" || x.kind === "vercel") && typeof x.id === "string" && /^[A-Za-z0-9][\w-]*$/.test(x.id)).map((x) => ({ kind: x.kind, id: String(x.id), name: String(x.name ?? x.id) })),
    tools: isObject(c.tools) ? Object.fromEntries(Object.entries(c.tools).filter((e) => typeof e[1] === "string")) : {},
    vendors: (Array.isArray(c.vendors) ? c.vendors : []).filter(isObject).filter((v) => typeof v.name === "string" && typeof v.feed === "string").map((v) => ({ name: String(v.name), feed: String(v.feed), packages: strings(v.packages), hosts: strings(v.hosts) }))
  };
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
var loadDaily = () => {
  const d = readJson(file("daily.json"));
  return isObject(d) && Array.isArray(d.findings) ? { ...d, told: strings(d.told) } : void 0;
};
var saveDaily = (d) => writeJson(file("daily.json"), d);
var loadAutos = () => {
  const a = readJson(file("auto.json"));
  return isObject(a) ? Object.fromEntries(Object.entries(a).filter(([, x]) => isObject(x) && Array.isArray(x.tried))) : {};
};
var saveAuto = (project, a) => writeJson(file("auto.json"), { ...loadAutos(), [project]: a });
var saveScan = (s) => writeJson(file("latest.json"), s);
var fingerprint = (f) => f.marks ? JSON.stringify({ marks: f.marks }) : JSON.stringify([
  f.outcome === "wait" ? "update" : f.outcome,
  f.available ?? "",
  f.deadline ?? "",
  f.plugin?.hash ?? "",
  f.outcome === "security" || f.outcome === "changed" ? f.change : "",
  (f.new_powers ?? []).length,
  ...f.new_behaviour?.length ? [f.new_behaviour.map((d) => `${d.kind} ${d.detail}`).sort()] : [],
  ...f.check === "cloud" || /^(?:route|workflow|waiting|startup-start):/.test(f.id) ? [f.change, f.entries ?? []] : [],
  ...f.id.startsWith("workflow:") ? [[...new Set(f.matches?.map((m) => m.file))].sort()] : [],
  ...f.scripts ? [[...f.scripts].sort()] : [],
  ...f.id.startsWith("files:") ? [f.entries ?? []] : [],
  // A script gets a new name with every release, so only that it is in a script counts.
  .../^keys(?:-test)?:/.test(f.id) ? [(f.entries ?? []).map((e) => e.replace(/ and \d+ more$/, "").replace(/, in \/.*$/, ", in a script"))] : []
]);
var marksOf = (print) => {
  try {
    return strings(JSON.parse(print).marks);
  } catch {
    return [];
  }
};
function isHidden(f, d, now = Date.now()) {
  const x = d[f.id];
  if (!x) return false;
  if (f.marks) {
    const seen = new Set(marksOf(x.fingerprint));
    if (f.marks.some((m) => !seen.has(m))) return false;
  } else if (x.fingerprint !== fingerprint(f)) return false;
  if (f.places) {
    const known2 = [...x.places ?? []];
    for (const p of f.places) {
      const i = known2.indexOf(p);
      if (i < 0) return false;
      known2.splice(i, 1);
    }
  }
  return x.action === "ignore" || Boolean(x.until && Date.parse(x.until) > now);
}
var isPrivate = (name, patterns) => patterns.some((p) => p.endsWith("*") ? name.startsWith(p.slice(0, -1)) : name === p);

// src/net.ts
async function get(url, read4, init, f) {
  try {
    const r = await f(url, { ...init, headers: { "user-agent": "maxwatch", ...init.headers }, signal: AbortSignal.timeout(3e4) });
    if (!r.ok) return { ok: false, error: `HTTP ${r.status}`, missing: r.status === 404 };
    return { ok: true, value: await read4(r) };
  } catch (e) {
    return { ok: false, error: e.name === "TimeoutError" ? "timed out" : "could not connect or read the answer" };
  }
}
var getJson = (url, init = {}, f = fetch) => get(url, (r) => r.json(), init, f);
var getText = (url, f = fetch) => get(url, (r) => r.text(), {}, f);
function git(args, cwd) {
  const safe = ["-c", "core.hooksPath=/dev/null", "-c", "protocol.allow=never", "-c", "protocol.https.allow=always", "-c", "protocol.ssh.allow=always", "-c", "core.fsmonitor=false", "-c", "core.autocrlf=false", "-c", "filter.lfs.smudge=", "-c", "filter.lfs.process=", "-c", "filter.lfs.required=false"];
  const { GIT_DIR: _d, GIT_WORK_TREE: _w, GIT_INDEX_FILE: _i, ...env } = process.env;
  return new Promise((done) => execFile(
    "git",
    [...safe, ...args],
    { cwd, timeout: 18e4, maxBuffer: 32 << 20, encoding: "utf8", env: { ...env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "", GCM_INTERACTIVE: "never", GIT_SSH_COMMAND: "ssh -oBatchMode=yes", GIT_LFS_SKIP_SMUDGE: "1" } },
    (e, out) => done({ code: e ? typeof e.code === "number" ? e.code : 1 : 0, out: out ?? "" })
  ));
}
var SAFE_URL = /^(https:\/\/[\w.@:/~+-]+|git@[\w.-]+:[\w./~+-]+|ssh:\/\/[\w.@:/~+-]+)$/;
var SAFE_REF = /^[\w][\w./+-]*$/;
var repoUrl = (repo) => `https://github.com/${repo}.git`;
async function checkout(url, ref, paths, history) {
  if (!SAFE_URL.test(url) || ref && (!SAFE_REF.test(ref) || ref.includes(".."))) return { ok: false, error: "its source address is not one Watch will download" };
  const dir = join2(stateDir(), "cache", sha(JSON.stringify([url, ref, history, paths])).slice(0, 16));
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
  const p = resolve(root, path);
  return (p === resolve(root) || p.startsWith(resolve(root) + sep)) && existsSync(p) ? p : null;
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
  const ids = [...new Set(hits.map((h) => h.id))], details2 = /* @__PURE__ */ new Map();
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < ids.length) {
      const id = ids[next++];
      const r = await getJson(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`, {}, f);
      if (r.ok) details2.set(id, r.value);
      else incomplete = "details of some advisories could not be read";
    }
  }));
  for (const { p, id } of hits) {
    const d = details2.get(id);
    if (d?.withdrawn) continue;
    const fixes = (d?.affected ?? []).filter((a) => a.package?.name?.toLowerCase() === p.name.toLowerCase()).flatMap((a) => a.ranges ?? []).filter((r) => r.type !== "GIT").flatMap((r) => r.events ?? []).map((e) => e.fixed).filter((x) => Boolean(x));
    const key3 = `${p.ecosystem}:${p.name}@${p.version}`, all2 = found.get(key3) ?? [];
    if (all2.some((a) => a.id === id || a.aliases.includes(id) || d?.aliases?.includes(a.id))) continue;
    all2.push({ id, aliases: d?.aliases ?? [], severity: id.startsWith("MAL-") ? "MALICIOUS" : (d?.database_specific?.severity ?? "UNRATED").toUpperCase(), summary: d?.summary ?? "", fixed: pickFix2(p.version, fixes) });
    found.set(key3, all2);
  }
  return { ok: true, value: { found, incomplete } };
}

// src/repos.ts
import { execFileSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync as readFileSync2 } from "node:fs";
import { basename, extname, join as join3, relative, sep as sep2 } from "node:path";
var SKIP = /* @__PURE__ */ new Set(["node_modules", ".git", "dist", "build", "out", ".next", ".vercel", ".turbo", "coverage", "vendor", ".venv", "venv", "__pycache__", "target", ".maxme", ".axme-code"]);
var LOCKS = /* @__PURE__ */ new Set(["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "uv.lock", "poetry.lock"]);
var AGENT_SKILLS = /(^|\/)\.(?:claude|cursor|codex|agents|gemini|windsurf)\/(?:skills|plugins)\//;
var isSample = (file3) => /(^|\/)(?:__fixtures__|fixtures?|testdata)\//i.test(file3) || AGENT_SKILLS.test(file3) && /(?:^|[/_.-])(?:samples?|examples?|fixtures?|demo|mocks?|tests?|test-project|templates?)(?=[/_.-]|$)/i.test(file3.replace(AGENT_SKILLS, "/"));
var shareable = (f) => /^\.github\//.test(f) || !f.split("/").slice(0, -1).some((d) => SKIP.has(d));
function projectFiles(root) {
  let files;
  try {
    files = execFileSync("git", ["-c", "core.fsmonitor=false", "-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "ignore"] }).split("\0").filter(Boolean);
  } catch {
  }
  const git2 = Boolean(files);
  if (!files) {
    files = [];
    const walk = (dir) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) {
          if (!SKIP.has(e.name)) walk(join3(dir, e.name));
        } else if (e.isFile()) files.push(relative(root, join3(dir, e.name)).split(sep2).join("/"));
      }
    };
    walk(root);
  }
  return { git: git2, files: files.filter(shareable) };
}
var partOf = (parts3, file3) => parts3.filter((p) => !p.at || file3.startsWith(`${p.at}/`)).sort((a, b) => b.at.length - a.at.length)[0];
function placeOf(repo, file3) {
  const p = partOf(repo.parts ?? [], file3);
  return p?.dir ? join3(p.dir, p.at ? file3.slice(p.at.length + 1) : file3) : join3(repo.path, file3);
}
function filesOf(path, parts3) {
  const whole = parts3.find((p) => !p.at && p.dir);
  if (whole) return projectFiles(whole.dir);
  const here = projectFiles(path);
  return { git: here.git, files: [...here.files.filter((f) => {
    const p = partOf(parts3, f);
    return !p || p.here;
  }), ...parts3.flatMap((p) => p.dir ? projectFiles(p.dir).files.map((f) => `${p.at}/${f}`).filter((f) => partOf(parts3, f) === p) : [])] };
}
function text(repo, file3, max) {
  try {
    const at2 = placeOf(repo, file3), st = lstatSync(at2);
    return st.isFile() && st.size <= max ? readFileSync2(at2, "utf8") : void 0;
  } catch {
    return void 0;
  }
}
function parseLock(file3, body) {
  const all2 = [], direct = /* @__PURE__ */ new Map(), name = basename(file3);
  const npm = (n, v, devOnly = false) => all2.push({ ecosystem: "npm", name: n, version: v, ...devOnly ? { devOnly } : {} });
  if (name === "package-lock.json" || name === "npm-shrinkwrap.json") {
    const j = JSON.parse(body);
    if (isObject(j.packages)) for (const [path, p] of Object.entries(j.packages)) {
      const i = path.lastIndexOf("node_modules/");
      if (i < 0 || !isObject(p) || typeof p.version !== "string" || p.link) continue;
      const n = typeof p.name === "string" ? p.name : path.slice(i + 13);
      npm(n, p.version, p.dev === true);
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
    let section = "", current2 = "";
    for (const line2 of body.split(/\r?\n/)) {
      const top = line2.match(/^(\w+):/);
      if (top) {
        section = top[1];
        continue;
      }
      if (section === "packages") {
        const m = line2.match(/^ {2}['"]?\/?((?:@[^@/'"\s]+\/)?[^@/'"\s]+)[@/](\d[^('":\s]*)/);
        if (m) npm(m[1], m[2]);
      }
      if (section === "importers" || section === "dependencies" || section === "devDependencies") {
        const dep = line2.match(/^ +['"]?((?:@[\w.~-]+\/)?[\w.~-]+)['"]?:\s*(\d[^\s(]*)?/);
        const v = line2.match(/^ +version:\s*['"]?(\d[^\s('"]*)/);
        if (v) {
          if (!direct.has(current2)) direct.set(current2, v[1]);
        } else if (dep && !["specifier", "version"].includes(dep[1])) {
          current2 = dep[1];
          if (dep[2] && !direct.has(current2)) direct.set(current2, dep[2]);
        }
      }
    }
  } else if (name === "yarn.lock") {
    let names = [];
    for (const line2 of body.split(/\r?\n/)) {
      if (/^\S.*:$/.test(line2) && !line2.startsWith("#")) names = [...line2.slice(0, -1).replaceAll('"', "").matchAll(/(?:^|,\s*)((?:@[^@/,\s]+\/)?[^@/,\s]+)@/g)].map((m) => m[1]);
      const v = line2.match(/^ {2}version:? "?(\d[^"\s]*)"?/);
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
        all2.push({ ecosystem: "PyPI", name: n, version: v });
        direct.set(n.toLowerCase().replace(/[_.]+/g, "-"), v);
      }
    }
  }
  const seen = /* @__PURE__ */ new Map();
  for (const p of all2) {
    const k = `${p.name}@${p.version}`, had = seen.get(k);
    if (!had) seen.set(k, p);
    else if (!p.devOnly) delete had.devOnly;
  }
  return { all: [...seen.values()], direct };
}
function readRepo(path, parts3 = []) {
  const { files, git: git2 } = filesOf(path, parts3), repo = { path, name: basename(path), ...parts3.length ? { parts: parts3 } : {}, git: git2, files, direct: [], locked: [], names: /* @__PURE__ */ new Set(), problems: [] };
  const locks = /* @__PURE__ */ new Map();
  const mark2 = (p, file3) => isSample(file3) ? { ...p, sample: true } : p;
  for (const f of files.filter((x) => LOCKS.has(basename(x)))) {
    const body = text(repo, f, 40 << 20);
    try {
      if (body === void 0) throw new Error();
      const l = parseLock(f, body);
      locks.set(f, l);
      repo.locked.push(...l.all.map((p) => mark2(p, f)));
    } catch {
      repo.problems.push(`${f} could not be read`);
    }
  }
  const lockedVersion = (manifest, name, py) => {
    const dirs = manifest.split("/").slice(0, -1);
    for (let i = dirs.length; i >= 0; i--) {
      const at2 = dirs.slice(0, i).join("/");
      for (const [f, l] of locks) if (/(uv|poetry)\.lock$/.test(f) === py && f.split("/").slice(0, -1).join("/") === at2) {
        const v = l.direct.get(py ? name.toLowerCase().replace(/[_.]+/g, "-") : name);
        if (v) return v;
      }
    }
    return void 0;
  };
  for (const f of files.filter((x) => basename(x) === "package.json")) {
    let j;
    try {
      j = JSON.parse(text(repo, f, 2 << 20) ?? "");
    } catch {
      repo.problems.push(`${f} could not be read`);
      continue;
    }
    if (!isObject(j)) continue;
    for (const kind2 of ["dependencies", "devDependencies", "optionalDependencies"]) for (const [name, range] of Object.entries(isObject(j[kind2]) ? j[kind2] : {})) {
      if (!isSample(f)) repo.names.add(name);
      if (typeof range !== "string" || /^(workspace|file|link|git|github|https?|portal|patch|catalog)[:+]|^[\w-]+\/[\w.-]+(#|$)/.test(range)) continue;
      const real3 = range.match(/^npm:((?:@[^@/]+\/)?[^@]+)@(.+)$/), v = lockedVersion(f, name, false), min = (real3?.[2] ?? range).match(/^[~^=v\s]*(\d+\.\d+\.\d+[\w.+-]*)$/)?.[1];
      if (v ?? min) repo.direct.push(mark2({ ecosystem: "npm", name: real3?.[1] ?? name, version: v ?? min, file: f, dev: kind2 === "devDependencies", exact: Boolean(v) }, f));
      if (!v && min) repo.locked.push(mark2({ ecosystem: "npm", name: real3?.[1] ?? name, version: min }, f));
    }
  }
  for (const f of files.filter((x) => /(^|\/)requirements[\w.-]*\.txt$/.test(x))) for (const line2 of (text(repo, f, 2 << 20) ?? "").split(/\r?\n/)) {
    const m = line2.match(/^\s*([\w.-]+)(?:\[[^\]]*\])?\s*==\s*([\w.+!-]+)/), any = line2.match(/^\s*([A-Za-z][\w.-]*)/);
    if (any && !isSample(f)) repo.names.add(any[1]);
    if (m) {
      const d = mark2({ ecosystem: "PyPI", name: m[1], version: m[2] }, f);
      repo.direct.push({ ...d, file: f, dev: /dev|test/.test(basename(f)), exact: true });
      repo.locked.push(d);
    }
  }
  for (const f of files.filter((x) => basename(x) === "pyproject.toml")) {
    const body = text(repo, f, 2 << 20) ?? "", names = /* @__PURE__ */ new Set();
    for (const block of body.matchAll(/^(?:dependencies|[\w-]+)\s*=\s*\[([\s\S]*?)^\s*\]|^dependencies\s*=\s*\[(.*)\]/gm)) for (const m of (block[1] ?? block[2] ?? "").matchAll(/["']([A-Za-z][\w.-]*)\s*(?:\[[^\]]*\])?\s*(?:[<>=~!;@ ][^"']*)?["']/g)) names.add(m[1]);
    for (const s of body.matchAll(/^\[tool\.poetry\.(?:group\.\w+\.)?(?:dev-)?dependencies\]\n([\s\S]*?)(?=^\[|(?![\s\S]))/gm)) for (const m of s[1].matchAll(/^([A-Za-z][\w.-]*)\s*=/gm)) if (m[1] !== "python") names.add(m[1]);
    for (const name of names) {
      const v = lockedVersion(f, name, true);
      if (v) {
        if (!isSample(f)) repo.names.add(name);
        repo.direct.push(mark2({ ecosystem: "PyPI", name, version: v, file: f, dev: false, exact: true }, f));
      }
    }
  }
  const once = (xs) => {
    const seen = /* @__PURE__ */ new Map();
    for (const p of [...xs.filter((x) => !x.sample), ...xs.filter((x) => x.sample)]) {
      const k = `${p.ecosystem}:${p.name}@${p.version}`, had = seen.get(k);
      if (!had) seen.set(k, p);
      else if (!p.sample && !p.devOnly) delete had.devOnly;
    }
    return [...seen.values()];
  };
  repo.locked = once(repo.locked);
  repo.direct = once(repo.direct);
  return repo;
}
var CODE = /* @__PURE__ */ new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".py", ".go", ".rb", ".rs", ".java", ".kt", ".swift", ".php", ".cs", ".vue", ".svelte", ".astro", ".sh", ".sql"]);
var CONFIG = /* @__PURE__ */ new Set([".json", ".jsonc", ".yaml", ".yml", ".toml", ".env", ".ini", ".properties"]);
var sourceText = (repo, file3) => text(repo, file3, 1 << 20);
function scanLines(repo, want, see) {
  for (const f of repo.files) {
    if (basename(f) === ".maxwatch.json" && !want.extra) continue;
    const base = basename(f), ext = base.startsWith(".env") ? ".env" : extname(base).toLowerCase();
    const doc = want.extra?.has(ext) ?? false;
    if (!CODE.has(ext) && !CONFIG.has(ext) && !doc || LOCKS.has(base) || /\.min\.\w+$|\.map$/.test(base)) continue;
    const body = text(repo, f, 1 << 20);
    if (!body) continue;
    const test = /(^|\/)(tests?|specs?|__tests__|__mocks__|fixtures?|mocks?|examples?|testdata)\/|[._-](test|spec|fixture|mock)s?\.|(^|\/)test_[^/]*$/i.test(f);
    const kind2 = test || isSample(f) ? "test" : doc ? "doc" : CONFIG.has(ext) ? "config" : "live";
    body.split("\n").forEach((line2, i) => {
      if (line2.length <= 5e3 && (want.comments || !/^\s*(\/\/|#|\*|--)/.test(line2))) see(line2, { file: f, line: i + 1, kind: kind2 });
    });
  }
}
var eachLine = (repo, see) => scanLines(repo, {}, see);
var words = (line2) => [...line2.matchAll(/[A-Za-z0-9][A-Za-z0-9._:/@-]{3,}/g)].map((m) => m[0].replace(/[.:/@-]+$/, ""));
function findNames(repo, names) {
  const out = /* @__PURE__ */ new Map();
  eachLine(repo, (line2, at2) => {
    const hit = /* @__PURE__ */ new Set();
    for (const word of words(line2)) for (const w of [word, word.slice(word.lastIndexOf("/") + 1)]) if (names.has(w)) hit.add(w);
    for (const w of hit) out.set(w, [...out.get(w) ?? [], { repo: repo.name, ...at2 }]);
  });
  return out;
}
function findApi(repo, tokens) {
  const out = /* @__PURE__ */ new Map(), dotted = /* @__PURE__ */ new Map();
  for (const t of tokens) if (/^v\d+\w*\//.test(t)) dotted.set(`.${t.replace(/^v\d+\w*\//, "").replaceAll("/", ".")}.`, t);
  eachLine(repo, (line2, at2) => {
    const hit = /* @__PURE__ */ new Set();
    for (const word of words(line2)) {
      for (let i = 0; i >= 0; ) {
        const part = word.slice(i);
        if (tokens.has(part)) hit.add(part);
        const next = part.search(/[./:]/);
        i = next < 0 ? -1 : i + next + 1;
      }
      const path = word.match(/v\d+\w*\/[\w/-]+/)?.[0];
      if (path) {
        for (const t of tokens) if (path.startsWith(`${t}/`)) hit.add(t);
      }
      if (word.includes(".")) {
        for (const [d, t] of dotted) if (`.${word}.`.includes(d)) hit.add(t);
      }
    }
    for (const t of hit) out.set(t, [...out.get(t) ?? [], { repo: repo.name, ...at2 }]);
  });
  return out;
}
function mentions(repo, hosts) {
  if (!hosts.length) return false;
  let found = false;
  eachLine(repo, (line2) => {
    found ||= hosts.some((h) => line2.includes(h));
  });
  return found;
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
var MODEL = /^(?=\S+$)(?=.*[-.:])(?:(?=.*\d)|(?:gpt|chatgpt|codex|claude|gemini|grok|command|text|computer-use|lyria|playai|accounts\/)[-/])/;
function checkModels(repos, list5) {
  const byName = /* @__PURE__ */ new Map();
  for (const r of list5) if (MODEL.test(r.model_id) && r.model_id.length > 4) byName.set(r.model_id, [...byName.get(r.model_id) ?? [], r]);
  const all2 = /* @__PURE__ */ new Map();
  for (const repo of repos) for (const [name, m] of findNames(repo, new Set(byName.keys()))) all2.set(name, [...all2.get(name) ?? [], ...m]);
  const perFile = /* @__PURE__ */ new Map();
  for (const [name, ms] of all2) for (const m of ms) {
    const k = `${m.repo}/${m.file}`;
    perFile.set(k, (perFile.get(k) ?? /* @__PURE__ */ new Set()).add(name));
  }
  const lists = [...perFile].filter(([, names]) => names.size >= LIST_SIZE);
  const isList = new Set(lists.map(([k]) => k));
  const out = lists.map(([k, names]) => ({ id: `modellist:${k}`, check: "api", item: k, change: `Names ${names.size} retired or retiring models, so it looks like a list and not calls`, outcome: "notice", action: "review", checked_at: today(), confidence: "low", next: "If the project picks models from this file, check it by hand." }));
  for (const [name, ms] of all2) {
    const rest = ms.filter((m) => !isList.has(`${m.repo}/${m.file}`));
    if (rest.length) all2.set(name, rest);
    else all2.delete(name);
  }
  return [...out, ...[...all2].map(([name, matches]) => {
    const rs = byName.get(name).sort((a, b) => (isDate(a.shutdown_date) ? a.shutdown_date : "9999").localeCompare(isDate(b.shutdown_date) ? b.shutdown_date : "9999"));
    const providers = [...new Map(rs.map((r) => [r.provider, r])).values()], first = rs[0], date = isDate(first.shutdown_date) ? first.shutdown_date.slice(0, 10) : void 0;
    const say2 = (r) => `${quote(r.provider, 40)}: ${isDate(r.shutdown_date) ? `${daysSince(r.shutdown_date) > 0 ? "shut down" : "shuts down"} ${r.shutdown_date.slice(0, 10)}` : "no shutdown date yet"}`;
    const instead = [...new Set(rs.flatMap((r) => r.replacement_models ?? []))].map((x) => quote(x, 60)).slice(0, 4);
    const onlyTests = matches.every((m) => m.kind === "test"), far = date !== void 0 && -daysSince(date) > 365;
    return {
      id: `model:${name}`,
      check: "api",
      item: `model ${name}`,
      change: `Being retired. ${providers.map(say2).join("; ")}`,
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
  { name: "OpenAI", feed: "https://developers.openai.com/api/docs/changelog.md", packages: /^openai$|^@openai\/|^@ai-sdk\/openai$|^langchain-openai$|^@langchain\/openai$/, hosts: ["api.openai.com"] },
  { name: "Anthropic", feed: "https://platform.claude.com/docs/en/release-notes/overview.md", packages: /^anthropic$|^@anthropic-ai\/|^@ai-sdk\/anthropic$|^langchain-anthropic$|^@langchain\/anthropic$/, hosts: ["api.anthropic.com"] },
  { name: "Supabase", feed: "https://supabase.com/changelog-rss.xml", packages: /^@supabase\/|^supabase$/, hosts: [".supabase.co"], files: /(^|\/)supabase\/config\.toml$/ },
  { name: "Vercel", feed: "https://vercel.com/atom", packages: /^@vercel\/|^vercel$|^next$|^ai$/, hosts: ["api.vercel.com"], files: /(^|\/)vercel\.(json|ts)$/ }
];
var escape = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function vendorList(own2) {
  const mine = own2.map((v) => ({ name: v.name, feed: v.feed, hosts: v.hosts, always: !v.packages.length && !v.hosts.length, packages: v.packages.length ? new RegExp(`^(?:${v.packages.map((p) => p.endsWith("*") ? `${escape(p.slice(0, -1))}.*` : escape(p)).join("|")})$`) : /^$/ }));
  return [...mine, ...VENDORS.filter((v) => !mine.some((m) => m.name.toLowerCase() === v.name.toLowerCase()))];
}
var BREAKS = /\b((?:can|may|will|could) break|update your (?:integration|code)|can no longer|deprecat\w*|breaking changes?|sunset\w*|end[- ]of[- ]life|end of support|retir(?:e|es|ed|ing|ement)|will be removed|(?:has|have) been removed|no longer (?:supported?s?|accepts?|returns?|available|works?)|now (?:returns? an? (?:\d+ )?error|requires?|rejects?)|action required|discontinu\w*|shut(?:ting)? down|removal of|migrate (?:from|before|by|to))\b/i;
var INTERNAL = /^(?:internal|ci|docs?|chores?|tests?|build|examples?|deps|refactor)(?:\([^)]*\))?:/i;
var STRONG = /\b(breaking change|action required|will be removed|end of support|deprecated)\b/i;
var plain = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&#x3C;/gi, "<").replace(/&amp;/g, "&");
var strip = (s) => s.replace(/<[^>]+>/g, " ").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "").replace(/\s+/g, " ").trim();
var COMMON = /* @__PURE__ */ new Set(["package.json", "next.config.js", "next.config.ts", "node.js", "next.js", "vercel.json", "config.toml", "tsconfig.json", "content-type", "read-only", "status_code", "end_user", "created_at", "updated_at", "user_id", "use-client", "anthropic-version", "anthropic-beta", "e.g", "i.e"]);
function apiNames(raw) {
  const marked = [...raw.matchAll(/`([^`\n]{4,80})`/g), ...raw.matchAll(/<code[^>]*>([^<]{4,80})<\/code>/g)].map((m) => m[1]);
  const paths = [...raw.matchAll(/(?<![\w.])\/?(v\d+(?:alpha|beta)?\d*\/[a-z][\w/-]+)/g)].map((m) => m[1]);
  const clean = marked.map((x) => plain(x).trim().replace(/^(?:GET|POST|PUT|PATCH|DELETE)\s+/, "").replace(/^\/+|\/+$|\(\)$|[:=].*$/g, "").replace(/^["']|["']$/g, ""));
  return [.../* @__PURE__ */ new Set([...clean, ...paths])].filter((x) => x.length >= 4 && /^[A-Za-z@][\w./@-]*$/.test(x) && (/[_/-]|\w\.\w/.test(x) || /[a-z][A-Z]/.test(x)) && !COMMON.has(x.toLowerCase()));
}
function parseFeed(xml) {
  if (!/<(rss|feed)[\s>]/i.test(xml.slice(0, 2e3))) return null;
  return [...xml.matchAll(/<(item|entry)[\s>]([\s\S]*?)<\/\1>/g)].map(([, , x]) => {
    const tag2 = (...names) => {
      for (const n of names) {
        const m = x.match(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`));
        if (m) return plain(m[1]);
      }
      return "";
    };
    const when2 = Date.parse(tag2("pubDate", "published", "updated")), raw = tag2("content:encoded", "content", "description", "summary"), title2 = strip(tag2("title"));
    return { title: title2, link: x.match(/<link[^>]*\shref="([^"]+)"/)?.[1] ?? strip(tag2("link")), date: Number.isNaN(when2) ? void 0 : new Date(when2).toISOString(), body: strip(raw), names: apiNames(`${tag2("title")}
${raw}`), short: false };
  });
}
var LABEL = /^(?:Feature|Update|Fix|Announcement|Deprecat\w+)(?:\s*·.*)?\s*$/;
var MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
function parseMarkdown(md, page2) {
  if (/^\s*<(!doctype|html)/i.test(md)) return null;
  const out = [], link = /^https:\/\/(developers\.openai|platform\.claude)\.com\//.test(page2) ? page2.replace(/\.md$/, "") : page2;
  let year, date, block = [], code = false;
  const flush = () => {
    if (date) {
      const items = [];
      const bullets = block.some((l) => /^[*-]\s/.test(l)) && !block.some((l) => l.trim() && !/^([*-]\s|\s|<\/?\w)/.test(l));
      if (bullets) for (const l of block) {
        if (/^[*-]\s/.test(l)) items.push(l.slice(2));
        else if (items.length) items[items.length - 1] += `
${l}`;
      }
      else for (const l of block) {
        if (!items.length || LABEL.test(l)) items.push(l);
        else items[items.length - 1] += `
${l}`;
      }
      for (const raw of items) {
        const lines = raw.trim().split("\n"), body = strip(raw), text5 = strip((LABEL.test(lines[0]) ? lines.slice(1) : lines).join("\n"));
        if (body) out.push({ title: (text5 || body).match(/^.{20,}?[.!?](?=\s|$)/)?.[0] ?? (text5 || body), link, date, body, names: apiNames(raw), short: true });
      }
    }
    block = [];
  };
  for (const line2 of md.split(/\r?\n/)) {
    if (/^\s*```/.test(line2)) code = !code;
    const h = !code && line2.match(/^(#{1,5})\s+(.*)$/);
    if (!h) {
      block.push(line2);
      continue;
    }
    const t = strip(h[2]), iso = t.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/), full = t.match(/\b([A-Z][a-z]{2})[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?,? (20\d\d)\b/), month = t.match(/^([A-Z][a-z]{2})[a-z]*,? (20\d\d)$/), day2 = t.match(/^([A-Z][a-z]{2})[a-z]*\.? (\d{1,2})$/);
    const make = (y, m, d) => {
      const n = MONTHS.indexOf(m.toLowerCase());
      return n < 0 ? void 0 : new Date(Date.UTC(y, n, Number(d))).toISOString();
    };
    if (!iso && !full && !month && !day2 && h[1].length > 3 && date) {
      block.push(t);
      continue;
    }
    flush();
    if (iso) date = (/* @__PURE__ */ new Date(`${iso[0]}T00:00:00Z`)).toISOString();
    else if (full) date = make(Number(full[3]), full[1], full[2]);
    else if (month) {
      year = Number(month[2]);
      date = void 0;
    } else if (day2 && year) date = make(year, day2[1], day2[2]);
    else if (h[1].length <= 2) date = void 0;
  }
  flush();
  return out.length ? out : null;
}
var readChangelog = (body, page2) => parseFeed(body) ?? parseMarkdown(body, page2);
var usesVendor = (r, v) => Boolean(v.always) || [...r.names].some((n) => v.packages.test(n)) || Boolean(v.files && r.files.some((f) => v.files.test(f))) || mentions(r, v.hosts);
async function checkVendors(repos, own2 = [], f = fetch) {
  const out = [], checked = [];
  await Promise.all(vendorList(own2).map(async (v) => {
    const users = repos.filter((r2) => usesVendor(r2, v));
    if (!users.length) return;
    const item2 = `${v.name} changelog`, r = await getText(v.feed, f), entries = r.ok ? readChangelog(r.value, v.feed) : null;
    if (!entries?.length) return void out.push({ id: `unknown:vendor:${v.name}`, check: "api", item: item2, change: `Not checked: ${r.ok ? "its format can't be read" : r.error}`, outcome: "unknown", action: "review", checked_at: today(), source_url: v.feed });
    checked.push(v.name);
    const hits = entries.filter((e) => e.date && daysSince(e.date) <= 90 && !INTERNAL.test(e.title) && (BREAKS.test(e.title) || (e.short ? BREAKS.test(e.body) : STRONG.test(e.body.slice(0, 1500)))));
    for (const e of hits) if (e.short && !BREAKS.test(e.title)) {
      const part = e.body.split(/(?<=[.!?])\s+(?=[A-Z])/).find((x) => BREAKS.test(x));
      if (part) e.title = `${quote(e.title, 110)} \u2026 ${part}`;
    }
    const wanted = new Set(hits.flatMap((e) => e.names)), found = /* @__PURE__ */ new Map();
    if (wanted.size) for (const repo of users) for (const [n, m] of findApi(repo, wanted)) found.set(n, [...found.get(n) ?? [], ...m]);
    const base = { check: "api", item: item2, action: "review", checked_at: today(), confidence: "low", scopes: users.map((x) => x.name) }, rest = [];
    for (const e of hits) {
      const names = e.names.filter((n) => found.get(n)?.some((m) => m.kind !== "test")), matches = [...new Map(names.flatMap((n) => found.get(n)).map((m) => [`${m.repo}/${m.file}:${m.line}`, m])).values()];
      if (!matches.length) {
        rest.push(e);
        continue;
      }
      out.push({
        ...base,
        id: `vendor:${v.name}:${sha(e.short ? e.body : e.link || e.title).slice(0, 12)}`,
        change: `\u201C${quote(e.title, 220)}\u201D`,
        outcome: "affects",
        released_at: e.date?.slice(0, 10),
        matches,
        source_url: /^https:\/\/[^\s<>"')]+$/.test(e.link) ? e.link : v.feed,
        next: `Your code uses ${names.slice(0, 5).map((n) => quote(n, 60)).join(", ")}, which this entry names. Read it to see whether your use is affected.`
      });
    }
    if (rest.length) out.push({
      ...base,
      id: `vendor:${v.name}:rest:${sha(rest.map((e) => e.link + e.title).sort().join("\n")).slice(0, 12)}`,
      outcome: "notice",
      source_url: (rest.length === 1 || rest[0].short) && /^https:\/\/[^\s<>"')]+$/.test(rest[0].link) ? rest[0].link : v.feed,
      change: `${rest.length} recent ${rest.length > 1 ? "entries mention" : "entry mentions"} something removed, retired or deprecated, with no match found in your code`,
      entries: rest.sort((a, b) => b.date.localeCompare(a.date)).map((e) => `${e.date.slice(0, 10)}: ${quote(e.title, 160)}`),
      next: "Picked by wording. A missing match is not proof that your code is unaffected."
    });
  }));
  return { findings: out, checked: checked.sort() };
}

// src/auto.ts
import { mkdirSync as mkdirSync7, rmSync as rmSync6, statSync as statSync5, writeFileSync as writeFileSync6 } from "node:fs";
import { basename as basename8, join as join15 } from "node:path";

// src/fix.ts
import { spawnSync } from "node:child_process";
import { existsSync as existsSync8, mkdirSync as mkdirSync6, readFileSync as readFileSync9, realpathSync as realpathSync2, rmSync as rmSync5, writeFileSync as writeFileSync5 } from "node:fs";
import { basename as basename7, dirname as dirname4, join as join14 } from "node:path";

// src/code.ts
import { extname as extname2 } from "node:path";

// src/keykinds.ts
var KINDS = [
  { name: "AWS access key", find: /\bAKIA[A-Z2-7]{16}\b/g },
  { name: "GitHub token", find: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{60,})/g },
  { name: "Anthropic key", find: /\bsk-ant-[\w-]{24,}/g },
  { name: "OpenAI key", find: /\bsk-(?!ant-|or-v1-)(?=[\w-]{0,200}\d)(?=[\w-]{0,200}[A-Z])(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{32,}/g },
  { name: "Stripe live key", find: /\b[sr]k_live_[A-Za-z0-9]{16,}/g },
  { name: "Stripe test key", find: /\b[sr]k_test_[A-Za-z0-9]{16,}/g, test: true },
  { name: "Slack token", find: /\bxox[abeprs]-[A-Za-z0-9-]{20,}/g },
  { name: "Slack webhook address", find: /hooks\.slack\.com\/services\/T\w+\/B\w+\/\w{16,}/g },
  { name: "npm token", find: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { name: "Resend key", find: /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}\b/g },
  { name: "SendGrid key", find: /\bSG\.[\w-]{16,}\.[\w-]{32,}/g },
  { name: "Telegram bot token", find: /\b\d{8,10}:AA[\w-]{33}\b/g },
  { name: "Supabase secret key", find: /\b(?:sb_secret_[\w-]{20,}|sbp_[a-f0-9]{40})\b/g },
  { name: "Database password", find: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^:\s/@"'`]{1,100}:[^@\s"'`]{6,300}@[\w.-]+/g },
  // AI services
  { name: "Google API key", find: /\bAIza[\w-]{35}(?![\w-])/g, open: true },
  { name: "Google Gemini key", find: /\bAQ\.Ab8RN6[\w-]{44}(?![\w-])/g },
  { name: "OpenRouter key", find: /\bsk-or-v1-[0-9a-f]{64}\b/g },
  { name: "Groq key", find: /\bgsk_[A-Za-z0-9]{52}\b/g },
  { name: "xAI key", find: /\bxai-(?=[\w-]{0,60}[A-Z])(?=[\w-]{0,60}\d)[\w-]{70,}/g },
  { name: "Perplexity key", find: /\bpplx-[A-Za-z0-9]{48}\b/g },
  { name: "Hugging Face token", find: /\bhf_(?=[a-z]*[A-Z])(?=[A-Z]*[a-z])[A-Za-z]{34}\b/g },
  { name: "Replicate token", find: /\br8_[A-Za-z0-9]{37}\b/g },
  { name: "NVIDIA key", find: /\bnvapi-[\w-]{60,}/g },
  { name: "Pinecone key", find: /\bpcsk_[A-Za-z0-9]{5,6}_[A-Za-z0-9]{63}\b/g },
  { name: "LangSmith key", find: /\blsv2_(?:pt|sk)_[0-9a-f]{32}_[0-9a-f]{10}\b/g },
  { name: "Tavily key", find: /\btvly-(?:[A-Za-z0-9]{6}-)?[A-Za-z0-9]{32,42}\b/g },
  { name: "Firecrawl key", find: /\bfc-[a-f0-9]{32}\b/g },
  // Hosting, databases and packages
  { name: "GitLab token", find: /\bgl(?:pat|dt|rt|ptt|soat|ft|imt|agent|cbt|ffct|oas)-(?=[\w-]{0,40}\d)[\w-]{20,}/g },
  { name: "Vercel token", find: /\bvc[pickar]_[\w-]{56}(?![\w-])/g },
  { name: "Cloudflare token", find: /\bcf[ua]t_[A-Za-z0-9]{40}[a-f0-9]{8}\b/g },
  { name: "DigitalOcean token", find: /\bdo[opr]_v1_[a-f0-9]{64}\b/g },
  { name: "Neon key", find: /\bnapi_[A-Za-z0-9]{64}\b/g },
  { name: "PlanetScale password", find: /\bpscale_(?:pw|tkn|oauth)_[\w=.-]{32,}/g },
  { name: "Render key", find: /\brnd_(?=[A-Za-z]*\d)[A-Za-z0-9]{28}\b/g },
  { name: "Fly.io token", find: /\bFlyV1 [\w=\-,/+]{100,}/g },
  { name: "Heroku key", find: /\bHRKU-AA[\w-]{58}(?![\w-])/g },
  { name: "Terraform token", find: /\b[A-Za-z0-9]{14}\.atlasv1\.[\w=-]{60,}/g },
  { name: "Databricks token", find: /\bdapi[a-f0-9]{32}\b/g },
  { name: "Docker token", find: /\bdckr_[po]at_[\w-]{27,}/g },
  { name: "Doppler token", find: /\bdp\.(?:pt|st|ct|sa|scim|audit)\.[\w.-]{40,}/g },
  { name: "PyPI token", find: /\bpypi-AgEIcHlwaS5vcmc[\w-]{50,}/g },
  { name: "RubyGems key", find: /\brubygems_[a-f0-9]{48}\b/g },
  { name: "Azure storage key", find: /\bAccountKey=[A-Za-z0-9+/]{86}==/g },
  { name: "Tailscale key", find: /\btskey-[a-z]+-?[A-Za-z0-9]{4,}CNTRL-[A-Za-z0-9]{20,}/g },
  // Work tools, shops and messages
  { name: "Linear key", find: /\blin_(?:api|oauth)_[A-Za-z0-9]{40}\b/g },
  { name: "Notion token", find: /\bntn_[0-9]{11}[A-Za-z0-9]{35}\b/g },
  { name: "Figma token", find: /\bfig[dor]_(?=[\w-]{0,40}\d)[\w-]{38,}/g },
  { name: "Airtable token", find: /\bpat[A-Za-z0-9]{14}\.[a-f0-9]{64}\b/g },
  { name: "Atlassian token", find: /\bATAT[\w=-]{100,}/g },
  { name: "Postman key", find: /\bPMAK-[a-f0-9]{24}-[a-f0-9]{34}\b/gi },
  { name: "Shopify token", find: /\bshp(?:at|ca|pa|ss)_[a-fA-F0-9]{32}\b/g },
  { name: "Square token", find: /\bsq0(?:atp|csp)-[\w-]{22,60}(?![\w-])|(?<![\w/+-])EAAA(?=[\w-]{0,59}\d)[\w-]{60}(?![\w/+=-])/g },
  { name: "Slack app or session token", find: /\bxapp-\d-[A-Z0-9]+-\d+-[a-z0-9]{20,}|\bxox[dc]-[\w%/+-]{40,}/g },
  { name: "Discord webhook address", find: /\bdiscord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/\d{17,19}\/[\w-]{68}/g },
  { name: "Teams webhook address", find: /\.webhook\.office\.com\/webhookb2\/[\w-]{36}@[\w-]{36}\/IncomingWebhook\/\w{32}/g },
  { name: "Brevo key", find: /\bxkeysib-[a-f0-9]{64}-[A-Za-z0-9]{16}\b/g },
  { name: "Polar token", find: /\bpolar_(?:oat|pat|at_[ou])_[\w-]{20,}/g },
  { name: "Mapbox secret token", find: /\bsk\.eyJ1Ijoi[\w-]{15,}\.[\w-]{22}/g },
  { name: "1Password service token", find: /\bops_eyJ[\w+/]{250,}/g },
  // Monitoring
  { name: "Sentry token", find: /\bsntry(?:u_[a-f0-9]{64}|s_eyJ[\w+/=]{40,})/g },
  { name: "PostHog personal key", find: /\bphx_[\w-]{41,}/g },
  { name: "Grafana token", find: /\bglsa_[A-Za-z0-9]{32}_[A-Fa-f0-9]{8}\b|\bglc_eyJ[\w+/=]{40,}/g }
];

// src/code.ts
var JWT = /\beyJ[\w-]{10,}\.(eyJ[\w-]{10,})\.[\w-]{20,}/g;
var PRIVATE_KEY = /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----(?:\\[rn]|["'`,+\s])*[A-Za-z0-9+/=]{40,}/;
var NAMED = /(?:secret|token|api_?key|passw(?:or)?d|private_?key|access_?key)\w*["']?\s*(?::\s*string\s*)?[:=]\s*(["'`])([^"'`\s]{16,})\1/gi;
var ENV = /^\s*(?:export\s+)?(\w*(?:SECRET|TOKEN|KEY|PASSW(?:OR)?D)\w*)\s*=\s*["']?([^"'\s#]{16,})/;
var YAML = /^\s*(?:-\s+)?["']?([\w.-]*(?:secret|token|api[_-]?key|passw(?:or)?d|private[_-]?key|access[_-]?key)\w*)["']?\s*:\s*([^"'\s#{}[\]$&*!|>][^"'\s#{}[\]$]{15,})\s*(?:#.*)?$/i;
var FALLBACK = /\b(\w{0,60}(?:secret|token|api_?key|passw(?:or)?d|private_?key|access_?key)\w*)["'\])]*\s*(?:\|\||\?\?|,)\s*(["'`])([^"'`\s]{16,})\2/gi;
var IN_URL = /\bhttps?:\/\/[^:\s/@"'`]{1,100}:([^@\s"'`/]{8,300})@[\w.-]+/g;
var PUBLIC_NAME = /^(?:NEXT_PUBLIC|VITE|PUBLIC|REACT_APP|EXPO_PUBLIC|NUXT_PUBLIC)_|PUBLISHABLE|PUBLIC_KEY|SITE_KEY/i;
var PLACEHOLDER = /example|placeholder|changeme|change[-_]me|replace|redacted|dummy|sample|your[-_]|my[-_]|xxx|\*\*\*|\.\.\.|<|\$\{|\{\{|%\(|123456|abcdef|user:pass|:password@|:postgres@|localhost|127\.0\.0\.1/i;
function entropy(s) {
  const n = /* @__PURE__ */ new Map();
  for (const c of s) n.set(c, (n.get(c) ?? 0) + 1);
  return -[...n.values()].reduce((sum, x) => sum + x / s.length * Math.log2(x / s.length), 0);
}
var fake = (s) => PLACEHOLDER.test(s) || new Set(s).size < 8;
var random = (s) => /[a-z]/i.test(s) && /\d/.test(s) && entropy(s) >= 3.5 && !/^(?:https?:|\/|\.|#|@)|\.(?:[jt]sx?|json|css|html)$/.test(s) && !/^[a-z]+(?:[-_./:][a-z0-9]{1,12})+$/.test(s);
function serviceRole(payload) {
  try {
    const p = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return p.role === "service_role" && p.iss !== "supabase-demo";
  } catch {
    return false;
  }
}
function known(text5) {
  const out = /* @__PURE__ */ new Map(), add2 = (name, test = false, open3 = false) => out.set(name, { name, sure: true, test, open: open3 });
  for (const s of KINDS) for (const m of text5.matchAll(s.find)) if (!fake(m[0])) {
    add2(s.name, s.test, s.open);
    break;
  }
  for (const m of text5.matchAll(JWT)) if (serviceRole(m[1])) {
    add2("Supabase service role key");
    break;
  }
  return out;
}
function keysAt(text5) {
  const out = KINDS.flatMap((s) => [...text5.matchAll(s.find)].filter((m) => !fake(m[0])).map((m) => ({ name: s.name, test: s.test ?? false, open: s.open ?? false, at: m.index, value: m[0] })));
  for (const m of text5.matchAll(JWT)) if (serviceRole(m[1])) out.push({ name: "Supabase service role key", test: false, open: false, at: m.index, value: m[0] });
  const p = privateKey(text5);
  if (p) out.push({ name: "Private key", test: false, open: false, at: p.index, value: p[0].slice(0, 120) });
  return out;
}
function secretsIn(line2, file3 = "") {
  const out = known(line2);
  if (!out.size) {
    const maybe = (name = "Possible key or password") => out.set(name, { name, sure: false, test: false, open: false });
    for (const m of line2.matchAll(NAMED)) if (!fake(m[2]) && random(m[2])) maybe();
    for (const m of line2.matchAll(FALLBACK)) if (!PUBLIC_NAME.test(m[1]) && !fake(m[3]) && random(m[3])) maybe();
    for (const m of line2.matchAll(IN_URL)) if (!fake(m[0])) maybe("Possible password in a web address");
    const e = file3 === "env" ? line2.match(ENV) : file3 === "yaml" ? line2.match(YAML) : null;
    if (e && !PUBLIC_NAME.test(e[1]) && !fake(e[2]) && random(e[2])) maybe();
  }
  return [...out.values()];
}
var knownIn = (text5) => [...known(text5).values()].some((s) => !s.test && !s.open);
var privateKey = (body) => {
  const m = body.match(PRIVATE_KEY);
  return m && !/example|xxxx|\.\.\./i.test(m[0]) ? m : null;
};
var liveSecrets = (body) => [...known(body).values(), ...privateKey(body) ? [{ name: "Private key", sure: true, test: false, open: false }] : []];
var OPEN_KEY = "This kind of key may be public, as for a map or Firebase, but only if it is limited";
var OPEN_NEXT = "Look at the key in Google Cloud. Limit it to your own website or app, and to the services it needs. If it has no limits, or can use Gemini, make a new one and keep it on the server.";
var DOCS = /* @__PURE__ */ new Set([".md", ".mdx", ".txt", ".html"]);
function checkSecrets(repos) {
  const out = [];
  for (const repo of repos) {
    const hits = /* @__PURE__ */ new Map();
    const see = (name, sure, test, at2, open3 = false) => {
      const k = `${at2.file}\0${name}`, h = hits.get(k) ?? { name, file: at2.file, sure, test, open: open3, matches: [] };
      h.matches.push({ repo: repo.name, ...at2 });
      hits.set(k, h);
    };
    const envFile2 = (f) => /(^|\/)\.env[^/]*$/.test(f);
    scanLines(repo, { comments: true, extra: DOCS }, (line2, at2) => {
      if (isSample(at2.file) || !repo.git && envFile2(at2.file)) return;
      const doc = DOCS.has(extname2(at2.file).toLowerCase());
      for (const s of secretsIn(line2, envFile2(at2.file) ? "env" : /\.ya?ml$/i.test(at2.file) ? "yaml" : "")) if (s.sure || !doc && at2.kind !== "test") see(s.name, s.sure && at2.kind !== "test", s.test || at2.kind === "test", at2, s.open);
    });
    for (const f of repo.files) {
      if (isSample(f) || !/\.(?:pem|key|p8|json|[cm]?[jt]sx?|py|rb|go|ya?ml|toml|sh|env)$|(^|\/)(?:\.env[^/]*|id_[a-z0-9]+)$/i.test(f) || !repo.git && (envFile2(f) || /\.(?:pem|key|p8)$/i.test(f))) continue;
      const body = sourceText(repo, f), m = body && privateKey(body);
      if (body && m) see("Private key", true, false, { file: f, line: body.slice(0, m.index).split("\n").length, kind: "config" });
    }
    for (const h of hits.values()) out.push({
      id: `secret:${repo.path}:${h.file}:${h.name}`,
      check: "code",
      item: `${h.name} in ${repo.name}/${h.file}`,
      outcome: h.test || h.open ? "notice" : "security",
      action: "replace",
      checked_at: today(),
      confidence: h.sure ? "high" : "low",
      matches: h.matches,
      ...h.open && h.sure ? { change: OPEN_KEY, next: OPEN_NEXT } : {
        change: h.sure ? "Written in the file, where anyone who can read the code can use it" : `This looks like a key or password written in ${h.matches[0].kind === "test" ? "a test, where most are made up" : "the file"}`,
        next: `${h.sure ? "" : "Open the file to see if it is real. Some keys are meant to be public. If it is a secret: "}Make a new one, switch the old one off, and keep the new one outside the code. Deleting the line isn't enough, because git keeps the old version.`
      }
    });
  }
  return out;
}
var IDENTITY = /* @__PURE__ */ new Set(["admin", "session", "sess", "sid", "member", "user", "uid", "account", "customer", "role", "auth", "authenticated", "login", "loggedin"]);
var HARMLESS = /theme|locale|lang|consent|csrf|xsrf|state|nonce|verifier|redirect|return|analytics|sidebar|banner|dismiss|preview|flash|seen|prefer|setting/;
function isIdentity(name) {
  const words2 = name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  return !HARMLESS.test(words2) && words2.split(/[^a-z0-9]+/).some((w) => IDENTITY.has(w));
}
var CHECKS = String.raw`(?:\w*(?:verif|validat|unseal|unsign|decrypt|hmac|timingsafe|authenticat|compare_digest)\w*|\w*session)`;
var SERVER = /\.(?:[cm]?[jt]sx?|py|vue|svelte|astro)$/;
var READ = /(?:\w*cookies?\w*(?:\(\))?\s*\)?\s*\??\.\s*get\(\s*|\bcookies\s*\[\s*|\bCOOKIES\s*\[\s*)(?:["'`]([\w.-]+)["'`]|([A-Za-z_$][\w$]*(?:\.[\w$]+)?))\s*[,)\]]|\breq(?:uest)?\.cookies\??\.(?!get\b|set\b|has\b|delete\b|getAll\b)([A-Za-z_$][\w$]*)/g;
var escape2 = (s) => s.replace(/[$.*+?()[\]{}|^\\]/g, "\\$&");
var uncomment = (body) => body.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).replace(/^[ \t]*(?:\/\/|#).*$/gm, "");
function unverifiedCookies(body, constants2 = /* @__PURE__ */ new Map()) {
  if (/^\s*["']use client["']/m.test(body) || /from\s+["']js-cookie["']/.test(body)) return [];
  const code = uncomment(body), out = [];
  for (const m of code.matchAll(READ)) {
    const ref = m[2]?.split(".").pop(), names = m[1] ? [m[1]] : m[3] ? [m[3]] : [...constants2.get(ref) ?? [ref]];
    const cookie = names.find(isIdentity);
    if (!cookie) continue;
    const start2 = Math.max(code.lastIndexOf(";", m.index), code.lastIndexOf("{", m.index), code.lastIndexOf("}", m.index), 0), before = code.slice(start2, m.index);
    if (new RegExp(`\\b${CHECKS}\\s*\\([^)]*$`, "i").test(before)) continue;
    const given = before.match(/(?:const|let|var)\s+(?:\{\s*value\s*:\s*)?([\w$]+)[^=]*=[^=]*$/)?.[1] ?? before.match(/^[;{}\s]*([\w$]+)\s*=[^=]*$/m)?.[1];
    if (given) {
      const rest = code.slice(m.index + m[0].length), end = rest.search(/^(?:export\s+)?(?:async\s+)?(?:function|def|class)\b|^export\s+(?:const|default)\b/m), scope = end < 0 ? rest : rest.slice(0, end), v = escape2(given);
      if (new RegExp(`\\b${CHECKS}\\s*\\([^;]{0,200}?\\b${v}\\b`, "i").test(scope)) continue;
      if (new RegExp(`(?:from\\s+["'\`]?\\w*sessions?\\b|\\bsessions?\\s*\\.\\s*(?:find|get|select)\\w*|from\\(\\s*["'\`]?\\w*sessions?)[\\s\\S]{0,300}?\\b${v}\\b`, "i").test(scope)) continue;
    }
    out.push({ cookie, line: code.slice(0, m.index).split("\n").length });
  }
  return out;
}
function checkLogins(repos) {
  const out = [];
  for (const repo of repos) {
    const files = repo.files.filter((f) => SERVER.test(f) && !isSample(f)), bodies = /* @__PURE__ */ new Map(), constants2 = /* @__PURE__ */ new Map();
    for (const f of files) {
      const body = sourceText(repo, f);
      if (!body) continue;
      if (/cookie/i.test(body)) bodies.set(f, body);
      for (const m of body.matchAll(/(?:^|\s)(?:const\s+)?([A-Za-z_$][\w$]*)\s*(?::\s*string\s*)?[:=]\s*["'`]([\w.-]{2,60})["'`]/g)) if (/cookie|session/i.test(m[1])) constants2.set(m[1], (constants2.get(m[1]) ?? /* @__PURE__ */ new Set()).add(m[2]));
    }
    const found = /* @__PURE__ */ new Map();
    for (const [file3, body] of bodies) {
      if (isTest(file3)) continue;
      for (const x of unverifiedCookies(body, constants2)) found.set(x.cookie, [...found.get(x.cookie) ?? [], { repo: repo.name, file: file3, line: x.line, kind: "live" }]);
    }
    for (const [cookie, matches] of found) out.push({
      id: `login:${repo.path}:${cookie}`,
      check: "code",
      item: `login cookie ${cookie} in ${repo.name}`,
      outcome: "security",
      action: "review",
      checked_at: today(),
      confidence: "low",
      matches,
      change: `Read in ${matches.length} place${matches.length > 1 ? "s" : ""} with no sign that its value is checked. If so, anyone who types a value into that cookie could pass as someone else`,
      next: "Read the code that uses it. It should be a signed value, or a random token looked up on the server. A name, an ID or the cookie merely being there is not enough."
    });
  }
  return out;
}
var isTest = (f) => /(^|\/)(tests?|specs?|e2e|__tests__|__mocks__|fixtures?|mocks?|testdata)\/|[._-](test|spec|fixture|mock)s?\.|(^|\/)test_[^/]*$/i.test(f);

// src/routes.ts
var uncomment2 = (body) => body.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).replace(/^[ \t]*\/\/.*$/gm, "").replace(/([;{}),]\s*)\/\/.*$/gm, "$1");
var CHECKED = new RegExp([
  String.raw`\b(?!\w*(?:configured|enabled|available|turnstile|captcha|bot)\w*\s*\()(?:get|require|verify|check|assert|validate|with|ensure|is|has|can|current|resolve)\w*(?:auth|session|user(?!By|Input|Agent)|admin|member|owner|login|signed|signature|jwt|token|permission|role|access|api_?key|secret|webhook)\w*\s*[(<]`,
  String.raw`\b(?:auth|guard|protect|authenticate|authorize|currentUser|protectedProcedure|constructEvent\w*|timingSafeEqual|safeCompare)\w*\s*\(`,
  String.raw`\.auth\.(?:getUser|getSession|getClaims|protect|api)\b`,
  String.raw`\bcreateHmac\s*\(`,
  String.raw`\b(?:webhooks?|wh)\.(?:verify|unwrap|constructEvent)\w*\s*\(`,
  String.raw`["'\x60](?:x-)?(?:authorization|[\w-]*(?:signature|api-key|secret|token))["'\x60]\s*[)\]]`,
  String.raw`[!=]==?\s*(?:\x60Bearer |process\.env\.\w*(?:SECRET|TOKEN|KEY|PASSWORD))|process\.env\.\w*(?:SECRET|TOKEN|KEY|PASSWORD)\w*\s*[!=]==?`
].join("|"), "i");
var ACTS = new RegExp([
  String.raw`\.(?:insert|upsert|update|delete|deleteMany|updateMany|createMany|insertOne|updateOne|deleteOne|rpc)\s*\(`,
  String.raw`\b(?:prisma|db|tx|client)\.\w+\.create\s*\(`,
  String.raw`\b(?:insert\s+into|update\s+["\w.]+\s+set|delete\s+from|INSERT\s+INTO|UPDATE\s+["\w.]+\s+SET|DELETE\s+FROM)\b`,
  String.raw`\bmethod\s*:\s*["\x27\x60](?:POST|PUT|PATCH|DELETE)\b`,
  String.raw`\b(?:save|delete|remove|update|insert|upsert|send|charge|refund|publish|approve|cancel|resend|post|book|notify|email)[A-Z]\w*\s*\(`,
  String.raw`\b(?:writeFile|unlink|rm)(?:Sync)?\s*\(`,
  String.raw`\.(?:emails|messages|chat\.completions|completions|responses|images|embeddings|refunds|charges|payouts|transfers|sessions|paymentIntents|subscriptions)\.(?:send|create|stream|generate|parse)\s*\(`,
  String.raw`\b(?:generateText|streamText|generateObject|streamObject)\s*\(`
].join("|"));
var OPEN = /(?:^|[/_-])(?:log-?in|log-?out|sign-?(?:in|up|out)|register|auth|oauth|callback|contact|newsletter|subscribe|unsubscribe|waitlist|feedback|health|csp-report|otp|(?:forgot|reset)-password|magic-link|checkout)(?=[/_-]|$)/i;
var TEST = /(^|\/)(tests?|specs?|e2e|__tests__|__mocks__|mocks?)\/|[._-](test|spec|mock)s?\./i;
var ROUTE = /^(?:.*\/)?(?:src\/)?app\/(.*\/)?route\.[cm]?[jt]sx?$/;
var PAGES = /^(?:.*\/)?(?:src\/)?pages\/(api\/.+)\.[cm]?[jt]sx?$/;
var FUNCTION = /^(.*\/)?supabase\/functions\/([\w-]+)\/index\.[jt]s$/;
var folderOf = (f) => f.replace(/(?:src\/)?(?:app|pages)\/.*$/, "");
function address(file3) {
  const m = file3.match(ROUTE)?.[1] ?? (ROUTE.test(file3) ? "" : file3.match(PAGES)?.[1]);
  return m === void 0 ? null : `/${m.split("/").filter((p) => p && !/^\(.*\)$|^@/.test(p) && p !== "index").join("/")}`;
}
function guards(code, path) {
  if (!/pathname\s*\??\.\s*(?:startsWith|match|includes|endsWith)|pathname\s*[!=]==?|\(\s*[\w.]*pathname\s*\)|createRouteMatcher/.test(code)) return true;
  const hits = (text5) => [...text5.matchAll(/["'`/^](\\?\/api[\w/\\-]*)/g)].some(([, p]) => {
    const at2 = p.replaceAll("\\", "").replace(/\/$/, "");
    return path === at2 || path.startsWith(`${at2}/`);
  });
  const open3 = [], rest = code.replace(/\bconst\s+\w*(?:public|open|allow|skip|ignore|unprotected|anonymous)\w*[^=]*=([\s\S]*?)(?:;|\n(?=\S)(?![\])}]))/gi, (_, paths) => {
    open3.push(paths);
    return "";
  });
  const named2 = /pathname\s*\??\.\s*(?:startsWith|match|includes)\(\s*["'`/]|pathname\s*[!=]==?\s*["'`]/.test(rest);
  return open3.length && !named2 ? !open3.some(hits) : hits(rest);
}
function covers(body, path) {
  const code = uncomment2(body);
  if (!CHECKED.test(code)) return false;
  const at2 = code.search(/\bmatcher\s*:/);
  if (!guards(at2 < 0 ? code : code.slice(0, at2), path)) return false;
  if (at2 < 0) return true;
  const rest = code.slice(at2), list5 = rest.match(/^matcher\s*:\s*\[([\s\S]*?)\]\s*,?\s*[}\n]/)?.[1] ?? rest.match(/^matcher\s*:\s*(["'`][^\n]*)/)?.[1] ?? "";
  return [...list5.matchAll(/(["'`])(\/.*?)\1/g)].some(([, , p]) => {
    try {
      return new RegExp(`^${p.replaceAll("\\\\", "\\").replace(/\/:\w+\*/g, "(?:/.*)?").replace(/\/:\w+\+?/g, "/[^/]+")}/?$`).test(path);
    } catch {
      return false;
    }
  });
}
function handlers(code, pages) {
  const line2 = (i) => code.slice(0, i).split("\n").length;
  if (pages) {
    const i = code.search(/export\s+default\b/);
    return i < 0 ? [] : [{ name: "", line: line2(i) }];
  }
  return [...code.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(POST|PUT|PATCH|DELETE)\b/g)].map((m) => ({ name: m[1], line: line2(m.index) }));
}
function openRoutes(repo) {
  const out = [], gates = repo.files.filter((f) => /^(?:.*\/)?(?:middleware|proxy)\.[cm]?[jt]s$/.test(f) && !isSample(f)).map((f) => ({ at: f.replace(/(?:src\/)?[^/]+$/, ""), body: sourceText(repo, f) ?? "" }));
  const open3 = /* @__PURE__ */ new Map();
  for (const f of repo.files.filter((x) => /(^|\/)supabase\/config\.toml$/.test(x))) {
    const names = [...(sourceText(repo, f) ?? "").matchAll(/^\[functions\.["']?([\w-]+)["']?\]([\s\S]*?)(?=^\[|(?![\s\S]))/gm)].filter((m) => /^\s*verify_jwt\s*=\s*false/m.test(m[2])).map((m) => m[1]);
    open3.set(f.replace(/supabase\/config\.toml$/, ""), new Set(names));
  }
  for (const file3 of repo.files) {
    if (isSample(file3) || TEST.test(file3)) continue;
    const fn = file3.match(FUNCTION), path = fn ? null : address(file3);
    if (fn ? !open3.get(fn[1] ?? "")?.has(fn[2]) || OPEN.test(fn[2]) : !path || OPEN.test(path)) continue;
    const code = uncomment2(sourceText(repo, file3) ?? "");
    if (!code || !ACTS.test(code) || CHECKED.test(code)) continue;
    if (fn) {
      out.push({ path: `Supabase function ${fn[2]}`, file: file3, line: 1 });
      continue;
    }
    if (gates.some((g) => g.at === folderOf(file3) && covers(g.body, path))) continue;
    for (const h of handlers(code, PAGES.test(file3) && !ROUTE.test(file3))) out.push({ path: `${h.name} ${path}`.trim(), file: file3, line: h.line });
  }
  return out;
}
function handlerBodies(repo) {
  return repo.files.flatMap((file3) => {
    const path = isSample(file3) || TEST.test(file3) ? null : address(file3);
    if (!path) return [];
    const whole = uncomment2(sourceText(repo, file3) ?? "");
    if (PAGES.test(file3) && !ROUTE.test(file3)) return whole ? [{ path, file: file3, line: 1, code: whole, whole }] : [];
    const starts2 = [...whole.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/g)];
    return starts2.map((m, i) => ({ path: `${m[1]} ${path}`, file: file3, line: whole.slice(0, m.index).split("\n").length, code: whole.slice(m.index, starts2[i + 1]?.index), whole }));
  });
}
function checkRoutes(repos) {
  return repos.flatMap((repo) => {
    const found = openRoutes(repo), n = found.length;
    if (!n) return [];
    return [{
      id: `route:${repo.path}:open`,
      check: "code",
      item: `API addresses in ${repo.name}`,
      outcome: "notice",
      action: "review",
      checked_at: today(),
      confidence: "low",
      change: `${n} address${n > 1 ? "es change" : " changes"} data, send${n > 1 ? "" : "s"} something or cost${n > 1 ? "" : "s"} money, with no sign that the caller is checked`,
      entries: found.map((x) => x.path).sort(),
      matches: found.map((x) => ({ repo: repo.name, file: x.file, line: x.line, kind: "live" })),
      next: "Read each one. It is fine if anyone may call it, if a function it uses checks the caller, or if the database itself refuses strangers. Otherwise check who is calling before it does anything."
    }];
  });
}

// src/workflows.ts
import { execFileSync as execFileSync2 } from "node:child_process";
var FILES = /^\.github\/workflows\/[^/]+\.ya?ml$|^\.github\/actions\/(?:.+\/)?action\.ya?ml$|^action\.ya?ml$/;
var OUTSIDE = /\b(?:pull_request_target|issues|issue_comment|discussion|discussion_comment|workflow_run)\b/g;
var THEIRS = /github\.(?:head_ref|event\.(?:(?:issue|pull_request|discussion|comment|review|review_comment)\.(?:title|body)|pull_request\.head\.(?:ref|label|repo\.default_branch)|workflow_run\.(?:head_branch|display_title|head_commit\.(?:message|author\.(?:name|email)))|(?:head_commit|commits\b[^}]*)\.(?:message|author\.(?:name|email))|pages\b[^}]*\.page_name))/;
var THEIR_CODE = /\bhead[._-](?:sha|ref|branch)\b|refs\/pull\/|github\.event\.pull_request\.(?:number|merge_commit_sha)|github\.event\.(?:issue\.)?number/;
var GATED = /author_association|\.label\.name|labels\.\*\.name|\.user\.login\s*[=!]=|github\.(?:actor|triggering_actor)\s*[=!]=|head\.repo\.(?:full_name|fork)|head_repository\.|workflow_run\.event\s*==|permission-level|^\s+environment:/m;
var indent = (l) => l.match(/^\s*/)[0].length;
var blank = (l) => !l.trim() || /^\s*#/.test(l);
function triggers(body) {
  const lines = body.split(/\r?\n/), i = lines.findIndex((l) => /^(["']?)on\1\s*:/.test(l));
  if (i < 0) return [];
  const same = lines[i].replace(/^(["']?)on\1\s*:/, "").replace(/\s#.*$/, "").trim();
  if (same) return same.replace(/[[\]{}"']/g, " ").split(/[\s,:]+/).filter(Boolean);
  const out = [];
  let level;
  for (const l of lines.slice(i + 1)) {
    if (blank(l)) continue;
    const item2 = l.match(/^(\s*)(?:-\s*)?["']?([\w]+)["']?\s*:?/);
    if (!item2 || indent(l) === 0 && !/^-/.test(l)) break;
    level ??= indent(l);
    if (indent(l) === level) out.push(item2[2]);
  }
  return out;
}
function parts(body) {
  const lines = body.split(/\r?\n/), uses = [], scripts = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], m = l.match(/^(\s*)(-\s+)?["']?(uses|run|script)["']?\s*:\s*(.*)$/);
    if (!m || blank(l)) continue;
    const at2 = m[1].length + (m[2]?.length ?? 0), value = m[4];
    if (m[3] === "uses") {
      const u = value.match(/^["']?([^\s"'@#]+)(?:@([^\s"'#]+))?["']?\s*(?:#\s*(.*))?$/);
      if (!u) continue;
      let from = i, to = i + 1;
      if (!m[2]) while (from > 0 && (blank(lines[from]) || indent(lines[from]) >= at2)) {
        from--;
        if (!blank(lines[from]) && /^\s*-\s/.test(lines[from]) && lines[from].match(/^\s*-\s+/)[0].length === at2) break;
      }
      while (to < lines.length && (blank(lines[to]) || indent(lines[to]) >= at2)) to++;
      uses.push({ name: u[1], ref: u[2] ?? "", note: u[3] ?? "", line: i + 1, with: lines.slice(from, to).filter((x) => !blank(x)).join("\n") });
    } else if (/^[|>]/.test(value)) {
      let to = i + 1;
      while (to < lines.length && (!lines[to].trim() || indent(lines[to]) > at2)) {
        scripts.push({ line: to + 1, text: lines[to] });
        to++;
      }
      i = to - 1;
    } else if (value) scripts.push({ line: i + 1, text: value });
  }
  return { uses, scripts };
}
function loose(u, own2) {
  if (u.name.startsWith("./") || u.name.startsWith("../") || u.name.startsWith("$/")) return null;
  if (u.name.startsWith("docker://")) return u.ref.startsWith("sha256:") ? null : `${u.name}${u.ref ? `@${u.ref}` : ""}`;
  const owner2 = u.name.split("/")[0].toLowerCase();
  if (["actions", "github", own2].includes(owner2) || /^[a-f\d]{40}(?:[a-f\d]{24})?$/i.test(u.ref)) return null;
  return `${u.name}@${u.ref || "?"}`;
}
var refuses = (u) => u.name === "actions/checkout" && !/allow-unsafe-pr-checkout:\s*["']?true/i.test(u.with) && Number(u.ref.match(/^v(\d+)/)?.[1] ?? u.note.match(/\bv?(\d+)(?:\.|\b)/)?.[1] ?? 0) >= 7;
function risks(file3, body) {
  const on = triggers(body).join(" ").match(OUTSIDE) ?? [], { uses, scripts } = parts(body), gated = GATED.test(body), out = [];
  const code = on.some((x) => ["pull_request_target", "issue_comment", "workflow_run"].includes(x));
  if (code) {
    for (const u of uses) if (/(?:^|\/)checkout$/.test(u.name)) {
      const ref = u.with.match(/^\s*(?:-\s+)?ref:\s*(.+)$/m)?.[1];
      if (ref && THEIR_CODE.test(ref) && !(refuses(u) && !on.includes("issue_comment"))) out.push({ file: file3, line: u.line, what: "code", sure: !gated });
    }
    for (const s of scripts) if (/\bgh\s+pr\s+checkout\b|\bgit\s+fetch\b.*\bpull\//.test(s.text) && !/^\s*#/.test(s.text)) out.push({ file: file3, line: s.line, what: "code", sure: !gated });
  }
  const renamed = new Set([...body.matchAll(/^[ \t]*(?:-[ \t]+)?([\w-]+)[ \t]*:.*?\$\{\{(.*?)\}\}/gm)].filter((m) => THEIRS.test(m[2])).map((m) => m[1]));
  const theirs = (x) => THEIRS.test(x) || [...x.matchAll(/\benv\.([\w-]+)/g)].some((m) => renamed.has(m[1]));
  for (const s of scripts) for (const m of s.text.matchAll(/\$\{\{(.*?)\}\}/g)) if (theirs(m[1])) {
    out.push({ file: file3, line: s.line, what: "text", sure: on.length > 0 && !gated });
    break;
  }
  return out;
}
function owner(root) {
  try {
    return execFileSync2("git", ["-C", root, "config", "--get", "remote.origin.url"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).match(/github\.com[:/]([\w.-]+)\//i)?.[1].toLowerCase() ?? "";
  } catch {
    return "";
  }
}
var workflowFiles = (repo) => repo.files.filter((f) => FILES.test(f) && !isSample(f));
function checkWorkflows(repos) {
  return repos.flatMap((repo) => {
    const files = workflowFiles(repo);
    if (!files.length) return [];
    const own2 = owner(repo.path), open3 = [], unpinned = /* @__PURE__ */ new Map(), out = [];
    for (const file3 of files) {
      const body = sourceText(repo, file3);
      if (body === void 0) {
        out.push({ id: `unknown:workflow:${repo.path}:${file3}`, check: "code", item: `${repo.name}/${file3}`, change: "Not checked: it could not be read", outcome: "unknown", action: "review", checked_at: today() });
        continue;
      }
      open3.push(...risks(file3, body));
      for (const u of parts(body).uses) {
        const x = loose(u, own2);
        if (x) unpinned.set(x, [...unpinned.get(x) ?? [], { repo: repo.name, file: file3, line: u.line, kind: "config" }]);
      }
    }
    const matches = (xs) => xs.map((x) => ({ repo: repo.name, file: x.file, line: x.line, kind: "config" }));
    for (const [what, change2, next] of [
      ["code", "It fetches the code of a pull request while your keys are there, so a stranger's pull request could run with them", "Build outside pull requests with the pull_request trigger, which gets no keys. Matters most in a public project; in a private one, only people you invited can do this."],
      ["text", "It puts text that others write, such as a title or a branch name, straight into a command, so that text can run as a command", 'Put the text in an env: value first and use it as "$NAME" in the command. Matters most in a public project; in a private one, only people you invited can do this.']
    ]) for (const sure of [true, false]) {
      const xs = open3.filter((x) => x.what === what && x.sure === sure);
      if (xs.length) out.push({ id: `workflow:${repo.path}:${what}${sure ? "" : "-maybe"}`, check: "code", item: `GitHub Actions in ${repo.name}`, change: sure ? change2 : `${change2}. Something in the workflow limits who can start it, or keeps your keys out`, outcome: sure ? "security" : "notice", action: "review", checked_at: today(), confidence: "low", matches: matches(xs), next, source_url: "https://docs.github.com/en/actions/reference/security/secure-use" });
    }
    if (unpinned.size) out.push({
      id: `workflow:${repo.path}:unpinned`,
      check: "code",
      item: `GitHub Actions in ${repo.name}`,
      outcome: "notice",
      action: "review",
      checked_at: today(),
      confidence: "high",
      change: `${unpinned.size} outside action${unpinned.size > 1 ? "s have" : " has"} no fixed version, so ${unpinned.size > 1 ? "their owners" : "its owner"}, or someone who breaks in there, can change what runs`,
      entries: [...unpinned.keys()].sort(),
      matches: [...unpinned.values()].flat(),
      next: "Replace the version with the full commit it stands for now, and keep the version behind it as a comment. Actions from GitHub itself are left out.",
      source_url: "https://docs.github.com/en/actions/reference/security/secure-use"
    });
    return out;
  });
}

// src/changes.ts
import { existsSync as existsSync3, lstatSync as lstatSync2, readFileSync as readFileSync4, rmSync as rmSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { dirname as dirname3, join as join5 } from "node:path";

// src/cooldown.ts
import { execFile as execFile2 } from "node:child_process";
import { existsSync as existsSync2, readFileSync as readFileSync3 } from "node:fs";
import { homedir as homedir3 } from "node:os";
import { basename as basename2, dirname as dirname2, join as join4 } from "node:path";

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

// src/cooldown.ts
var LOCK = { "package-lock.json": "npm", "npm-shrinkwrap.json": "npm", "pnpm-lock.yaml": "pnpm", "yarn.lock": "yarn", "bun.lock": "bun", "uv.lock": "uv", "poetry.lock": "poetry" };
var installed = (tool) => new Promise((done) => execFile2(tool, ["--version"], { cwd: homedir3(), timeout: 15e3, encoding: "utf8", windowsHide: true, env: { ...process.env, NO_UPDATE_NOTIFIER: "1", CI: "1" } }, (e, out) => done(e ? void 0 : out.match(/\d+\.\d+\.\d+/)?.[0])));
var atLeast = (v, min) => v !== void 0 && (compare(v, min) ?? -1) >= 0;
var LOOSE = "pnpm waits a day by itself, but still installs a newer version when no older one fits";
var text2 = (f) => {
  try {
    return readFileSync3(f, "utf8");
  } catch {
    return "";
  }
};
var plain2 = (v) => v.trim().replace(/^["']|["']$/g, "");
function setting(texts, find) {
  for (const t of texts) {
    const m = t.match(find);
    if (m) return plain2(m[1]);
  }
  return void 0;
}
function flat(toml) {
  let table3 = "";
  return toml.split(/\r?\n/).map((l) => {
    const t = l.match(/^\s*\[{1,2}\s*([^[\]=,]+?)\s*\]{1,2}\s*(?:#.*)?$/);
    if (t) {
      table3 = `${t[1]}.`;
      return `[${t[1]}]`;
    }
    return /^\s*(?:"[^"=]*"|[\w.-]+)\s*=/.test(l) ? table3 + l.trim() : l;
  }).join("\n");
}
function list(texts, key3) {
  const at2 = new RegExp(`^${key3}[ \\t]*[:=][ \\t]*`, "m");
  for (const t of texts) {
    const clean = t.replace(/(^|[ \t])#.*$/gm, ""), m = clean.match(at2);
    if (!m) continue;
    const rest = clean.slice(m.index + m[0].length), line2 = rest.split(/\r?\n/, 1)[0].trim();
    if (rest.startsWith("[")) return [...rest.slice(1, rest.includes("]") ? rest.indexOf("]") : void 0).matchAll(/"([^"\n]*)"|'([^'\n]*)'|([^\s,'"]+)/g)].map((x) => x[1] ?? x[2] ?? x[3]).filter(Boolean);
    if (line2) return [plain2(line2)];
    const out = [];
    for (const l of rest.split(/\r?\n/).slice(1)) {
      const i = l.match(/^[ \t]*-[ \t]+(.*)$/);
      if (i) out.push(plain2(i[1]));
      else if (l.trim()) break;
    }
    return out;
  }
  return [];
}
var SECOND = 1e3;
var MINUTE = 60 * SECOND;
var HOUR = 60 * MINUTE;
var DAY = 24 * HOUR;
var UNITS = [[/^(?:ms|millis.*)$/, 1], [/^s(?:ecs?|econds?)?$/, SECOND], [/^m(?:ins?|inutes?)?$/, MINUTE], [/^h(?:rs?|ours?)?$/, HOUR], [/^d(?:ays?)?$/, DAY], [/^w(?:ks?|eeks?)?$/, 7 * DAY]];
function length(value, unit) {
  const v = value.trim().toLowerCase();
  if (/^(?:false|null|)$/.test(v)) return 0;
  if (/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(v)) return Number(v) * unit;
  const iso = v.match(/^p(?:(\d+)w)?(?:(\d+)d)?(?:t(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?)?$/);
  if (iso) return Number(iso[1] ?? 0) * 7 * DAY + Number(iso[2] ?? 0) * DAY + Number(iso[3] ?? 0) * HOUR + Number(iso[4] ?? 0) * MINUTE + Number(iso[5] ?? 0) * SECOND;
  if (/^\d{4}-\d\d-\d\d/.test(v)) {
    const at2 = Date.parse(value.trim());
    return Number.isNaN(at2) ? void 0 : Date.now() - at2;
  }
  const parts3 = [...v.replace(/^-/, "").replace(/\s+ago$/, "").matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)[\s,]*/g)];
  if (!parts3.length || parts3.map((p) => p[0]).join("") !== v.replace(/^-/, "").replace(/\s+ago$/, "")) return void 0;
  let sum = 0;
  for (const p of parts3) {
    const u = UNITS.find(([r]) => r.test(p[2]));
    if (!u) return void 0;
    sum += Number(p[1]) * u[1];
  }
  return sum;
}
var say = (ms) => {
  const [n, unit] = ms >= HOUR ? [ms / HOUR, "hour"] : ms >= MINUTE ? [ms / MINUTE, "minute"] : [ms / SECOND, "second"], r = Math.floor(n * 10) / 10;
  return `${r} ${unit}${r === 1 ? "" : "s"}`;
};
var UNREAD = "a waiting time is set, but Watch can't read how long it is";
var judge = (ms, off) => ms === void 0 ? { notes: [UNREAD] } : ms <= 0 ? { gap: off } : ms < DAY ? { gap: `it waits only ${say(ms)}, less than a day` } : {};
var BARE = ["q0z", "k7-w", "lodash"];
var SCOPED = ["@q0/z", "@k7/w-x", "@types/node"];
function matcher(pattern, slash) {
  const p = pattern.replace(/\*{3,}/g, "**");
  if (p.length > 200 || (p.match(/\*+/g)?.length ?? 0) > 6) return () => false;
  const r = new RegExp(`^${p.split(/(\*\*\/|\*+|\?)/).map((x) => x === "**/" ? "(?:.*/)?" : x === "**" || x === "*" && slash ? ".*" : x === "*" ? "[^/]*" : x === "?" ? "[^/]" : x.replace(/[.+^${}()|[\]\\]/g, "\\$&")).join("")}$`);
  return (name) => r.test(name);
}
var shown = (p) => {
  const own2 = p.match(/^@([^/*?]+)\/\*+$/);
  return own2 ? `all of @${own2[1]}` : quote(p.replace(/\*+/g, "\u2026"), 60);
};
function exempt(tool, items) {
  const names = items.map((i) => {
    const at2 = i.lastIndexOf("@");
    return tool === "yarn" && at2 > 0 ? { name: i.slice(0, at2), text: /^\*?$/.test(i.slice(at2 + 1)) ? i.slice(0, at2) : i } : { name: i, text: i };
  });
  let bare = false, scoped = false;
  const narrow = [];
  for (const { name, text: t } of names) {
    if (tool === "npm" && name.startsWith("!")) continue;
    if (name.startsWith("!")) {
      bare = scoped = true;
      continue;
    }
    if (!/[*?]/.test(name)) {
      narrow.push(quote(t, 60));
      continue;
    }
    if (tool === "bun" || tool === "poetry") continue;
    const m = matcher(name, tool === "pnpm"), b = BARE.every(m), s = SCOPED.every(m);
    bare ||= b;
    scoped ||= s;
    if (!b && !s) narrow.push(shown(t));
  }
  if (bare || scoped) return { gap: `a waiting time is set, but ${bare && scoped ? "every package" : bare ? "every package without a scope such as @name" : "every package with a scope such as @name"} is exempt from it` };
  return narrow.length ? { notes: [`not waiting: ${narrow.slice(0, 5).join(", ")}${narrow.length > 5 ? ` and ${narrow.length - 5} more` : ""}`] } : {};
}
var both = (...s) => {
  const g = s.find((x) => x.gap);
  return g ? { gap: g.gap } : { notes: s.flatMap((x) => x.notes ?? []) };
};
var PYPI = /^(?:pypi|https?:\/\/(?:www\.)?pypi\.org(?:\/.*)?)$/i;
function uv(texts) {
  const env = process.env.UV_EXCLUDE_NEWER, off = "no waiting time is set", away = [];
  const own2 = (body, key3) => {
    const inline = body.match(new RegExp(`^${key3}[ \\t]*=[ \\t]*\\{([^}]*)\\}`, "m"))?.[1] ?? "", rows = [...body.matchAll(new RegExp(`^${key3}\\.([^=\\n]+)=([^#\\n]*)`, "gm"))].map((m) => [m[1], m[2]]);
    for (const [name, value] of [...[...inline.matchAll(/([\w."'-]+)\s*=\s*("[^"]*"|'[^']*'|[^\s,]+)/g)].map((m) => [m[1], m[2]]), ...rows]) if ((length(plain2(value), DAY) ?? DAY) < DAY) away.push(plain2(name));
  };
  let main2 = env || setting(texts, /^exclude-newer[ \t]*=[ \t]*([^#\n]*)/m);
  for (const t of texts) {
    own2(t, "exclude-newer-package");
    for (const part of t.split(/^(?=\[)/m).filter((x) => x.startsWith("[index]"))) {
      const get3 = (k) => setting([part], new RegExp(`^index\\.${k}[ \\t]*=[ \\t]*([^#\\n]*)`, "m")), wait = get3("exclude-newer"), name = get3("name") ?? get3("url") ?? "";
      own2(part, "index\\.exclude-newer-package");
      if (wait === void 0) continue;
      if (get3("default") === "true" || PYPI.test(get3("url") ?? "")) main2 = wait;
      else if ((length(wait, DAY) ?? DAY) < DAY) away.push(`everything from ${redact(name)}`);
    }
  }
  return main2 === void 0 ? { gap: off } : both(judge(length(main2, DAY), off), exempt("uv", [...new Set(away)]));
}
async function waiting(tool, dir, version) {
  const home2 = homedir3(), conf = process.env.XDG_CONFIG_HOME || join4(home2, ".config"), support = join4(home2, "Library/Application Support"), here = (f) => text2(join4(dir, f)), none = "no waiting time is set", off = "waiting is switched off";
  let named2;
  try {
    const p = readJson(join4(dir, "package.json"))?.packageManager;
    named2 = typeof p === "string" && p.startsWith(`${tool}@`) ? p.match(/\d+\.\d+\.\d+/)?.[0] : void 0;
  } catch {
  }
  const rows = (texts, key3) => {
    for (const t of texts) {
      const all2 = [...t.matchAll(new RegExp(`^[ \\t]*${key3}(?:\\[\\])?[ \\t]*=[ \\t]*(.*)$`, "gm"))];
      if (all2.length) return all2.map((m) => plain2(m[1].replace(/\s[;#].*$/, ""))).filter(Boolean);
    }
    return [];
  };
  switch (tool) {
    case "npm": {
      const files = [here(".npmrc"), text2(join4(home2, ".npmrc"))], get3 = (t, k) => {
        const v2 = rows([t], k)[0];
        return v2 === "null" ? void 0 : v2;
      };
      const from = files.find((t) => get3(t, "before") ?? get3(t, "min-release-age")) ?? "", before = get3(from, "before"), age = get3(from, "min-release-age");
      if (before) {
        const at2 = Date.parse(before);
        return both(judge(Number.isNaN(at2) ? void 0 : Date.now() - at2, none), exempt(tool, rows(files, "min-release-age-exclude")));
      }
      const state = judge(length(age ?? "", DAY), none);
      if (state.gap === none) return state;
      const v = await version("npm");
      return v && !atLeast(v, "11.10.0") ? { gap: `a waiting time is set, but npm ${v} is too old to know it (11.10 or later does)` } : both(state, exempt(tool, rows(files, "min-release-age-exclude")));
    }
    case "pnpm": {
      const v = named2 ?? await version("pnpm"), eleven = atLeast(v, "11.0.0"), space = here("pnpm-workspace.yaml");
      const yaml = [space, ...eleven || !v ? [text2(join4(conf, "pnpm/config.yaml")), text2(join4(home2, "Library/Preferences/pnpm/config.yaml"))] : []];
      const rc = eleven ? [] : [here(".npmrc"), text2(join4(home2, ".npmrc")), text2(join4(conf, "pnpm/rc")), text2(join4(home2, "Library/Preferences/pnpm/rc"))];
      const set = setting(yaml, /^minimumReleaseAge[ \t]*:[ \t]*([^#\n]*)/m) ?? rows(rc, "minimum-release-age")[0], strict = setting(yaml, /^minimumReleaseAgeStrict[ \t]*:[ \t]*([^#\n]*)/m);
      const away = () => {
        const y = list(yaml, "minimumReleaseAgeExclude");
        return exempt(tool, y.length ? y : rows(rc, "minimum-release-age-exclude"));
      };
      if (set === void 0) return eleven ? both(away(), strict === "true" ? {} : { notes: [LOOSE] }) : { gap: v ? `pnpm ${v} has no waiting time of its own before version 11` : "no waiting time is set, and Watch could not tell the version of pnpm" };
      const state = judge(length(set, MINUTE), off);
      return state.gap === off ? state : v && !atLeast(v, "10.16.0") ? { gap: `a waiting time is set, but pnpm ${v} is too old to know it (10.16 or later does)` } : both(state, away(), strict === "false" ? { notes: ["minimumReleaseAgeStrict is false, so pnpm still installs a newer version when no older one fits"] } : {});
    }
    case "yarn": {
      if (!/^__metadata:/m.test(here("yarn.lock"))) return { gap: "Yarn 1 can't wait" };
      const files = [here(".yarnrc.yml"), text2(join4(home2, ".yarnrc.yml"))], set = setting(files, /^npmMinimalAgeGate[ \t]*:[ \t]*([^#\n]*)/m), v = named2 ?? files[0].match(/^yarnPath:.*yarn-(\d+\.\d+\.\d+)/m)?.[1];
      const state = set === void 0 ? atLeast(v, "4.15.0") ? {} : { gap: none } : judge(length(set, MINUTE), off);
      if (state.gap === off || state.gap === none) return state;
      if (v && !atLeast(v, "4.10.0")) return { gap: `a waiting time is set, but Yarn ${v} is too old to know it (4.10 or later does)` };
      const scopes = [];
      for (const t of files) {
        let inside4 = false, scope = "";
        for (const l of t.split(/\r?\n/)) {
          if (/^\S/.test(l)) {
            if (!l.startsWith("#")) inside4 = /^npmScopes:/.test(l);
            continue;
          }
          const head2 = l.match(/^\s+["']?([\w.-]+)["']?:\s*(?:#.*)?$/), gate = l.match(/^\s+npmMinimalAgeGate:\s*([^#]*)/);
          if (inside4 && head2) scope = head2[1];
          if (inside4 && scope && gate && (length(plain2(gate[1]), MINUTE) ?? DAY) < DAY) scopes.push(`@${scope}/*`);
        }
      }
      return both(state, exempt(tool, [...list(files, "npmPreapprovedPackages"), ...scopes]));
    }
    case "bun": {
      const files = [here("bunfig.toml"), text2(join4(process.env.XDG_CONFIG_HOME || home2, ".bunfig.toml"))].map(flat);
      return both(judge(length(setting(files, /^install\.minimumReleaseAge[ \t]*=[ \t]*([^#\n]*)/m) ?? "", SECOND), none), exempt(tool, list(files, "install\\.minimumReleaseAgeExcludes")));
    }
    // A uv.toml, even an empty one, makes uv ignore the settings in pyproject.toml next to it.
    case "uv":
      return uv([existsSync2(join4(dir, "uv.toml")) ? flat(here("uv.toml")) : flat(here("pyproject.toml")).replace(/^(\[?)tool\.uv\./gm, "$1"), flat(text2(join4(conf, "uv/uv.toml")))]);
    case "poetry": {
      const files = [here("poetry.toml"), text2(join4(conf, "pypoetry/config.toml")), text2(join4(support, "pypoetry/config.toml"))].map(flat), sources = list(files, "solver\\.min-release-age-exclude-source");
      return both(
        judge(length(setting(files, /^solver\.min-release-age[ \t]*=[ \t]*([^#\n]*)/m) ?? "", DAY), none),
        sources.some((s) => PYPI.test(s)) ? { gap: "a waiting time is set, but everything from PyPI is exempt from it" } : {},
        exempt(tool, [...list(files, "solver\\.min-release-age-exclude"), ...sources.map((s) => `everything from ${redact(s)}`)])
      );
    }
  }
}
var HOW = {
  npm: "npm: min-release-age=7 in ~/.npmrc",
  pnpm: "pnpm: minimumReleaseAge: 10080 in pnpm-workspace.yaml",
  yarn: "Yarn 4: npmMinimalAgeGate: 7d in ~/.yarnrc.yml",
  bun: "Bun: minimumReleaseAge = 604800 under [install] in ~/.bunfig.toml",
  uv: 'uv: exclude-newer = "7 days" in ~/.config/uv/uv.toml',
  poetry: "Poetry: poetry config solver.min-release-age 7"
};
var projectLocks = (r) => r.files.filter((x) => LOCKS.has(basename2(x)) && !isSample(x)).map((lock2) => ({ lock: lock2, tool: LOCK[basename2(lock2)] }));
async function checkCooldown(repos, ask3 = installed) {
  const known2 = /* @__PURE__ */ new Map(), version = (t) => {
    if (!known2.has(t)) known2.set(t, ask3(t));
    return known2.get(t);
  };
  const entries = [], notes = [], tools = /* @__PURE__ */ new Set();
  let theirs = false, loose2 = false, away = false;
  for (const r of repos) for (const { tool, lock: f } of projectLocks(r)) {
    const at2 = dirname2(f), state = await waiting(tool, dirname2(placeOf(r, f)), version), where = `${r.name}${at2 === "." ? "" : `/${at2}`} (${tool})`;
    if (state.gap) {
      entries.push(`${where}: ${state.gap}`);
      tools.add(tool);
      theirs ||= /less than a day|is exempt|switched off/.test(state.gap);
    }
    for (const n of state.notes ?? []) {
      notes.push(`${where}: ${n}`);
      loose2 ||= n === LOOSE;
      away ||= n.startsWith("not waiting: ");
    }
  }
  const out = [], base = { check: "package", outcome: "notice", action: "review", checked_at: today(), confidence: "high" };
  const how = async (t) => {
    const v = t === "npm" ? await version("npm") : void 0;
    return HOW[t] + (t !== "npm" || atLeast(v, "11.10.0") ? "" : v ? `, after updating npm: yours is ${v}, and only 11.10 or later knows this setting` : ", which needs npm 11.10 or later");
  };
  if (entries.length) out.push({
    ...base,
    id: "waiting:packages",
    item: "brand-new package versions",
    entries: [...new Set(entries)].sort(),
    change: `${entries.length} project folder${entries.length > 1 ? "s" : ""} would install a version less than a day old, when a stolen package is most often still online`,
    next: `${theirs ? "A project's own setting wins over yours, so change a line that is too weak there first. " : ""}One line in your own settings makes every ${theirs ? "other " : ""}project wait. ${(await Promise.all([...tools].map(how))).join(". ")}. An urgent security fix then waits too, unless you exempt that package.`
  });
  if (notes.length) out.push({
    ...base,
    id: "waiting:exceptions",
    item: "exceptions to the waiting time",
    entries: [...new Set(notes)].sort(),
    change: "New package versions wait in these projects, with exceptions. That can be on purpose",
    next: [away ? "Check that you know the names that don't wait." : "", loose2 ? "To make pnpm's wait strict, set it yourself: minimumReleaseAge: 1440 in pnpm-workspace.yaml. It then stops with an error instead of installing a newer version." : ""].filter(Boolean).join(" ") || "Look at the setting named above.",
    ...loose2 ? { source_url: "https://pnpm.io/settings/dependency-resolution" } : {}
  });
  return out;
}

// src/changes.ts
var SEMVER = /^v?\d+\.\d+\.\d+$/;
function commitOf(refs, ref) {
  const all2 = new Map(refs.split("\n").flatMap((l) => {
    const m = l.match(/^([a-f\d]{40})\t(refs\/\S+)$/);
    return m ? [[m[2], m[1]]] : [];
  }));
  const at2 = (tag2) => all2.get(`refs/tags/${tag2}^{}`) ?? all2.get(`refs/tags/${tag2}`), sha2 = at2(ref), branch = all2.get(`refs/heads/${ref}`);
  if (!sha2 || ref.includes("^")) return branch ? "it follows a branch, so which version to stay on is your choice" : "its repository has no version with that name";
  if (branch && branch !== sha2) return "it is the name of a version and of a branch, and they differ";
  if (SEMVER.test(ref)) return { sha: sha2, label: ref };
  const exact = [...all2.keys()].flatMap((r) => {
    const t = r.match(/^refs\/tags\/([^^]+)$/)?.[1];
    return t && SEMVER.test(t) && at2(t) === sha2 ? [t] : [];
  });
  const near = exact.filter((t) => t.startsWith(`${ref}.`));
  return { sha: sha2, label: (near.length ? near : exact).sort((a, b) => compare(b.replace(/^v/, ""), a.replace(/^v/, "")) ?? 0)[0] ?? ref };
}
function pinLine(line2, u, to) {
  const end = line2.endsWith("\r") ? "\r" : "", body = end ? line2.slice(0, -1) : line2, from = `${u.name}@${u.ref}`, i = body.indexOf(from);
  if (i < 0) return line2;
  const rest = body.slice(i + from.length), quote2 = rest.match(/^["']/)?.[0] ?? "", note2 = u.note.trim().replace(/^v?\d+(?:\.\d+)*\s*/, "");
  return `${body.slice(0, i)}${u.name}@${to.sha}${quote2} # ${to.label}${note2 ? ` ${note2}` : ""}${end}`;
}
function pinActions(repo, go) {
  const own2 = owner(repo.path), done = /* @__PURE__ */ new Set(), left = /* @__PURE__ */ new Map(), known2 = /* @__PURE__ */ new Map();
  for (const file3 of workflowFiles(repo)) {
    const body = sourceText(repo, file3);
    if (body === void 0) continue;
    const lines = body.split("\n");
    for (const u of parts(body).uses) {
      const what = loose(u, own2);
      if (!what) continue;
      const at2 = u.name.match(/^([\w.-]+\/[\w.-]+)(?:\/[\w./-]+)?$/)?.[1];
      if (!at2 || !u.ref) {
        left.set(what, "it isn't a version in a GitHub repository");
        continue;
      }
      if (/^slsa-framework\/slsa-github-generator\//i.test(u.name)) {
        left.set(what, "it only works with its version name, by its own design");
        continue;
      }
      if (!known2.has(at2)) {
        const r = go("git", ["ls-remote", "--heads", "--tags", `https://github.com/${at2}`], repo.path);
        known2.set(at2, r.code === 0 ? r.out : null);
      }
      const refs = known2.get(at2), to = refs == null ? "its repository could not be read" : commitOf(refs, u.ref);
      if (typeof to === "string") {
        left.set(what, to);
        continue;
      }
      const now = pinLine(lines[u.line - 1], u, to);
      if (now === lines[u.line - 1]) {
        left.set(what, "its line could not be changed safely");
        continue;
      }
      lines[u.line - 1] = now;
      done.add(`${what}: ${to.label}, commit ${to.sha.slice(0, 12)}`);
    }
    if (lines.join("\n") !== body) writeFileSync2(join5(repo.path, file3), lines.join("\n"));
  }
  return { done: [...done].sort(), left: [...left].map(([w, why]) => `${w}: ${why}`).sort() };
}
var FROM = { npm: "11.10.0", pnpm: "10.16.0", yarn: "4.10.0", bun: "1.3.0", uv: "0.9.17", poetry: "2.4.0" };
var LINE = {
  npm: { file: ".npmrc", line: "min-release-age=1" },
  pnpm: { file: "pnpm-workspace.yaml", line: "minimumReleaseAge: 1440" },
  yarn: { file: ".yarnrc.yml", line: "npmMinimalAgeGate: 1d" },
  bun: { file: "bunfig.toml", table: "install", line: "minimumReleaseAge = 86400" },
  uv: { file: "pyproject.toml", table: "tool.uv", line: 'exclude-newer = "1 day"' },
  poetry: { file: "poetry.toml", table: "solver", line: "min-release-age = 1" }
};
function addLine(body, line2, table3) {
  const eol = /\r\n/.test(body) ? "\r\n" : "\n", start2 = !body || body.endsWith("\n") ? body : body + eol;
  if (!table3) return `${start2}${line2}${eol}`;
  const head2 = new RegExp(`^[ \\t]*\\[[ \\t]*${table3.replace(".", "[ \\t]*\\.[ \\t]*")}[ \\t]*\\][ \\t]*(?:#.*)?$`, "m").exec(start2.replace(/\r/g, " "));
  if (!head2) return `${start2}${start2 ? eol : ""}[${table3}]${eol}${line2}${eol}`;
  const at2 = start2.indexOf("\n", head2.index) + 1;
  return `${start2.slice(0, at2)}${line2}${eol}${start2.slice(at2)}`;
}
var yarnVersion = (dir) => {
  const p = readJson(join5(dir, "package.json"))?.packageManager, rc = join5(dir, ".yarnrc.yml");
  return (typeof p === "string" ? p.match(/^yarn@(\d+\.\d+\.\d+)/)?.[1] : void 0) ?? (existsSync3(rc) ? readFileSync4(rc, "utf8").match(/^yarnPath:.*yarn-(\d+\.\d+\.\d+)/m)?.[1] : void 0);
};
async function addWaiting(repo, go, version = installed) {
  const done = [], left = [];
  for (const { tool, lock: lock2 } of projectLocks(repo)) {
    const at2 = dirname3(lock2), dir = join5(repo.path, at2), state = await waiting(tool, dir, version), where = `${at2 === "." ? "" : `${at2}/`}`;
    if (!state.gap) continue;
    if (!/^no waiting time is set$|has no waiting time of its own/.test(state.gap)) {
      left.push(`${lock2}: ${state.gap}`);
      continue;
    }
    const v = tool === "yarn" ? yarnVersion(dir) : tool === "npm" || tool === "pnpm" ? FROM[tool] : await version(tool);
    if ((v ? compare(v, FROM[tool]) ?? -1 : -1) < 0) {
      left.push(`${lock2}: ${v ? `${tool} ${v} is too old` : `the version of ${tool} is unknown`}, and only ${FROM[tool]} or later knows this setting`);
      continue;
    }
    const set = tool === "uv" && existsSync3(join5(dir, "uv.toml")) ? { file: "uv.toml", line: LINE.uv.line } : LINE[tool], path = join5(dir, set.file), had = existsSync3(path);
    if (had && !lstatSync2(path).isFile()) {
      left.push(`${where}${set.file}: it is a link to another place`);
      continue;
    }
    if (tool === "uv" && !had) {
      left.push(`${lock2}: there is no pyproject.toml next to it`);
      continue;
    }
    if (go("git", ["check-ignore", "-q", set.file], dir).code === 0) {
      left.push(`${where}${set.file}: git leaves this file out, so the setting would reach nobody else`);
      continue;
    }
    const before = had ? readFileSync4(path, "utf8") : "", lockBefore = readFileSync4(join5(repo.path, lock2), "utf8"), undo = () => {
      if (had) writeFileSync2(path, before);
      else rmSync2(path, { force: true });
      writeFileSync2(join5(repo.path, lock2), lockBefore);
    };
    writeFileSync2(path, set.file === "uv.toml" ? `${set.line}
${before}` : addLine(before, set.line, "table" in set ? set.table : void 0));
    if (tool === "uv") {
      const r = go("uv", ["lock"], dir), same = (b) => parseLock(lock2, b).all.map((p) => `${p.name}@${p.version}`).sort().join();
      if (r.code !== 0 || same(readFileSync4(join5(repo.path, lock2), "utf8")) !== same(lockBefore)) {
        undo();
        left.push(`${lock2}: ${r.code !== 0 ? "uv could not bring its lock file up to date" : "it would also change package versions"}`);
        continue;
      }
    }
    const now = await waiting(tool, dir, version);
    if (now.gap) {
      undo();
      left.push(`${lock2}: ${now.gap}`);
      continue;
    }
    done.push(`${where}${set.file}: ${set.line}`);
  }
  return { done, left };
}

// src/github.ts
import { constants, cpSync, existsSync as existsSync4, mkdirSync as mkdirSync3, readdirSync as readdirSync2, rmSync as rmSync3, statSync, writeFileSync as writeFileSync3 } from "node:fs";
import { join as join6 } from "node:path";
var slugOf = (url) => url?.match(/^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1];
var KEEP_DAYS = 14;
var HEAVY = "png jpg jpeg gif webp avif heic ico bmp tif tiff psd ai mp4 mov webm avi mp3 wav m4a ogg woff woff2 ttf otf eot pdf zip gz tgz tar 7z rar dmg exe bin wasm glb gltf onnx parquet sqlite db".split(" ");
var either = (ext) => [...ext].map((c) => /[a-z]/.test(c) ? `[${c}${c.toUpperCase()}]` : c).join("");
var CALM = ["core.symlinks=false", "submodule.recurse=false", "fetch.recurseSubmodules=false", "gc.auto=0", "maintenance.auto=false"].flatMap((x) => ["-c", x]);
var GH = ["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential"];
var home = () => join6(stateDir(), "projects");
var placeFor = (repo) => join6(home(), sha(repo.toLowerCase()).slice(0, 16));
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function alone(dir, job, busy2) {
  const lock2 = `${dir}.lock`;
  mkdirSync3(home(), { recursive: true, mode: 448 });
  for (let i = 0; ; i++) {
    try {
      mkdirSync3(lock2);
      break;
    } catch {
      if (i > 240) return busy2();
      try {
        if (Date.now() - statSync(lock2).mtimeMs > 10 * 6e4) rmSync3(lock2, { recursive: true, force: true });
      } catch {
      }
      await sleep(250);
    }
  }
  try {
    return await job();
  } finally {
    rmSync3(lock2, { recursive: true, force: true });
  }
}
var addressesOf = (url) => (repo) => [/^https:/.test(url) ? `https://github.com/${repo}.git` : url, `https://github.com/${repo}.git`];
async function newestOf(addresses, go) {
  for (const [i, from] of addresses.entries()) {
    const sign = i ? GH : [], r = await go([...CALM, ...sign, "ls-remote", "--symref", from, "HEAD"], home());
    if (r.code === 0) return { from, sign, branch: r.out.match(/^ref: refs\/heads\/(\S+)\s+HEAD$/m)?.[1], commit: r.out.match(/^([0-9a-f]{40,64})\s+HEAD$/m)?.[1] };
  }
  return void 0;
}
async function headOf(url, go = git, addresses = addressesOf(url)) {
  const repo = slugOf(url);
  mkdirSync3(home(), { recursive: true, mode: 448 });
  return repo ? (await newestOf(addresses(repo), go))?.commit : void 0;
}
async function copyOf(url, go = git, addresses = addressesOf(url)) {
  const repo = slugOf(url);
  if (!repo) return { ok: false, error: "it isn't on GitHub" };
  const dir = placeFor(repo), note2 = `${dir}.json`;
  const earlier = (why) => {
    let had;
    try {
      had = readJson(note2);
    } catch {
    }
    return isObject(had) && had.ready === true && had.repo === repo && typeof had.at === "string" && daysSince(had.at) <= KEEP_DAYS && existsSync4(join6(dir, ".git")) ? { ok: true, value: { repo, branch: String(had.branch), commit: String(had.commit), dir, at: had.at, late: why } } : { ok: false, error: why };
  };
  return alone(dir, async () => {
    const there = await newestOf(addresses(repo), go);
    if (!there) return earlier("GitHub could not be reached, or gave no access");
    const { from, sign, branch, commit: newest2 } = there;
    if (!branch || !newest2) return { ok: false, error: "its main branch on GitHub is empty" };
    const now = earlier("");
    if (now.ok && now.value.commit === newest2 && now.value.branch === branch) {
      const at3 = (/* @__PURE__ */ new Date()).toISOString();
      writeJson(note2, { ready: true, repo, branch, commit: newest2, at: at3 });
      return { ok: true, value: { repo, branch, commit: newest2, dir, at: at3 } };
    }
    const run3 = async (...args) => (await go([...CALM, ...sign, ...args], dir)).code === 0;
    if (!existsSync4(join6(dir, ".git"))) {
      rmSync3(dir, { recursive: true, force: true });
      mkdirSync3(dir, { recursive: true, mode: 448 });
      if (!await run3("init", "-q", "--template=")) return { ok: false, error: "Watch's copy could not be made" };
    }
    mkdirSync3(join6(dir, ".git", "info"), { recursive: true });
    writeFileSync3(join6(dir, ".git", "info", "attributes"), "* -filter -text -eol -ident -working-tree-encoding\n");
    const fetched = await run3("config", "remote.origin.url", from) && await run3("config", "remote.origin.promisor", "true") && await run3("config", "remote.origin.partialclonefilter", "blob:none") && await run3("fetch", "-q", "--no-tags", "--depth=1", "--filter=blob:none", "origin", `+refs/heads/${branch}`);
    if (!fetched) return earlier("the download from GitHub failed");
    writeJson(note2, { ready: false });
    const commit = (await go([...CALM, "rev-parse", "FETCH_HEAD"], dir)).out.trim();
    if (!/^[0-9a-f]{40,64}$/.test(commit) || !await run3("sparse-checkout", "set", "--no-cone", "/*", ...HEAVY.map((x) => `!*.${either(x)}`)) || !await run3("checkout", "-q", "--force", "--detach", commit)) return { ok: false, error: "the download from GitHub failed" };
    const at2 = (/* @__PURE__ */ new Date()).toISOString();
    writeJson(note2, { ready: true, repo, branch, commit, at: at2 });
    return { ok: true, value: { repo, branch, commit, dir, at: at2 } };
  }, () => earlier("another check was reading it"));
}
var STATES = 5;
async function earlierStates(repo, see, go = git) {
  const dir = placeFor(repo), old = `${dir}.before`;
  if (!existsSync4(join6(dir, ".git"))) return false;
  return alone(dir, async () => {
    try {
      const now = (await go(["rev-parse", "HEAD"], dir)).out.trim(), past = [...new Set((await go(["reflog", "show", "--format=%H", "HEAD"], dir)).out.split("\n"))].filter((c) => /^[0-9a-f]{40,64}$/.test(c) && c !== now).slice(0, STATES);
      if (!past.length) return true;
      rmSync3(old, { recursive: true, force: true });
      cpSync(dir, old, { recursive: true, mode: constants.COPYFILE_FICLONE });
      for (const c of past) if ((await go([...CALM, "checkout", "-q", "--force", "--detach", c], old)).code === 0 && await see(old)) break;
      return true;
    } finally {
      rmSync3(old, { recursive: true, force: true });
    }
  }, () => false);
}
var copyDir = placeFor;
function dropCopies(used) {
  const keep = new Set(used.map((r) => placeFor(r)));
  let there = [];
  try {
    there = readdirSync2(home());
  } catch {
    return;
  }
  for (const n of there) if (/^[0-9a-f]{16}(?:\.json|\.before)?$/.test(n) && !keep.has(join6(home(), n.slice(0, 16)))) rmSync3(join6(home(), n), { recursive: true, force: true });
}

// src/history.ts
import { mkdirSync as mkdirSync5, rmSync as rmSync4, statSync as statSync4 } from "node:fs";
import { basename as basename5, join as join11 } from "node:path";

// src/mcp.ts
var VERSION = "0.22.0";
var MODERN = "2026-07-28";
var LEGACY = "2025-06-18";
var CLIENT = { name: "maxwatch", version: VERSION };
var LIMIT = 8 * 1024 * 1024;
var canon = (x) => Array.isArray(x) ? x.map(canon) : isObject(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])])) : x;
async function read(r, id) {
  if (!r.body) return void 0;
  const stream = /text\/event-stream/i.test(r.headers.get("content-type") ?? ""), reader = r.body.getReader(), dec = new TextDecoder();
  let text5 = "", size = 0;
  const parse = (s) => {
    try {
      const j = JSON.parse(s);
      return isObject(j) ? j : void 0;
    } catch {
      return void 0;
    }
  };
  try {
    for (; ; ) {
      const { done, value } = await reader.read();
      if (value) {
        size += value.length;
        if (size > LIMIT) return void 0;
        text5 += dec.decode(value, { stream: true });
      }
      if (stream) {
        const events = text5.split(/\r?\n\r?\n/);
        text5 = done ? "" : events.pop();
        for (const e of events) {
          const j = parse(e.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n"));
          if (j && j.id === id) return j;
        }
      }
      if (done) return stream ? void 0 : parse(text5);
    }
  } finally {
    reader.cancel().catch(() => {
    });
  }
}
async function listTools(url, f = fetch) {
  let id = 0;
  const post = async (method, params, headers, note2 = false) => {
    const mine = ++id;
    const r = await f(url, { method: "POST", signal: AbortSignal.timeout(2e4), headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "user-agent": "maxwatch", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", ...note2 ? {} : { id: mine }, method, params }) });
    if (note2) {
      await r.body?.cancel();
      return { status: r.status };
    }
    return { status: r.status, body: await read(r, mine).catch(() => void 0), session: r.headers.get("mcp-session-id") ?? void 0 };
  };
  const all2 = async (headers, meta) => {
    const tools = [];
    let cursor;
    for (let page2 = 0; page2 < 50; page2++) {
      const r = await post("tools/list", { ...meta, ...cursor ? { cursor } : {} }, headers), res = r.body?.result;
      if (!isObject(res) || !Array.isArray(res.tools)) return r;
      tools.push(...res.tools);
      if (typeof res.nextCursor !== "string" || !res.nextCursor) return { ...r, tools };
      cursor = res.nextCursor;
    }
    return { status: 0 };
  };
  try {
    let r = await all2({ "mcp-protocol-version": MODERN, "mcp-method": "tools/list" }, { _meta: { "io.modelcontextprotocol/protocolVersion": MODERN, "io.modelcontextprotocol/clientInfo": CLIENT, "io.modelcontextprotocol/clientCapabilities": {} } });
    if (!r.tools && r.status !== 401 && r.status !== 403) {
      const hi = await post("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: CLIENT }, {}), res = hi.body?.result;
      if (hi.status === 401 || hi.status === 403) r = hi;
      else if (isObject(res)) {
        const headers = { "mcp-protocol-version": String(res.protocolVersion ?? LEGACY), ...hi.session ? { "mcp-session-id": hi.session } : {} };
        await post("notifications/initialized", {}, headers, true);
        if (isObject(res.capabilities) && !res.capabilities.tools) r = { status: 200, tools: [] };
        else r = await all2(headers, {});
        if (hi.session) await f(url, { method: "DELETE", headers, signal: AbortSignal.timeout(5e3) }).then((x) => x.body?.cancel()).catch(() => {
        });
      }
    }
    if (r.status === 401 || r.status === 403) return { ok: false, why: "signin", error: "needs a sign-in" };
    if (!r.tools) return { ok: false, why: "failed", error: r.status >= 400 ? `HTTP ${r.status}` : "it did not give a list of tools" };
    const tools = {};
    for (const t of r.tools) if (isObject(t) && typeof t.name === "string") tools[t.name] = sha(JSON.stringify(canon({ title: t.title, description: t.description, inputSchema: t.inputSchema, outputSchema: t.outputSchema, annotations: t.annotations })));
    return { ok: true, tools, hash: sha(JSON.stringify(canon(tools))) };
  } catch (e) {
    return { ok: false, why: "failed", error: e.name === "TimeoutError" ? "timed out" : "could not connect" };
  }
}

// src/page.ts
import { chmodSync, existsSync as existsSync6, mkdirSync as mkdirSync4, readFileSync as readFileSync7, renameSync as renameSync2, writeFileSync as writeFileSync4 } from "node:fs";
import { join as join10 } from "node:path";

// src/score.ts
var BANDS = [
  { band: "now", from: 80, title: "Critical", when: "Look now" },
  { band: "week", from: 60, title: "High", when: "Look this week" },
  { band: "later", from: 30, title: "Medium", when: "With the next update" },
  { band: "low", from: 0, title: "Low", when: "When you have time" }
];
var bandOf = (score) => BANDS.find((b) => score >= b.from);
var runsSite = (project, sites) => {
  const p = project.toLowerCase();
  return sites.some((s) => {
    const host2 = s.toLowerCase().replace(/^www\./, "");
    return p === host2 || p.length > 3 && p === host2.split(".")[0];
  });
};
var SEVERITY = { CRITICAL: 70, HIGH: 50, MODERATE: 30, MEDIUM: 30, LOW: 10 };
function rateAdvisory(f, ctx) {
  const a = f.advisory;
  if (a.severity === "MALICIOUS") return { score: 100, why: ["the package itself is reported as malicious"] };
  const known2 = SEVERITY[a.severity], why = [known2 === void 0 ? "no published severity" : `published as ${a.severity.toLowerCase()}`], site = f.scopes?.find((s) => runsSite(s, ctx.sites));
  let score = known2 ?? 50;
  const add2 = (n, reason) => {
    score += n;
    why.push(reason);
  };
  if (a.listed) add2(10, "your project lists it itself");
  else add2(-10, "brought in by another package");
  if (site) add2(10, `${site} runs a website you watch`);
  if (a.dev) add2(-30, "used only for development");
  if (a.exploited) {
    score = Math.max(score, 90);
    why.push("attackers already use this problem");
  }
  return { score: Math.min(100, Math.max(0, score)), why };
}
var FIXED = [
  [/^keys:/, 95, "every visitor of the website can read the key"],
  [/^files:/, 95, "anyone can download it"],
  [/^scripts:/, 80, "new code runs for visitors of the website"],
  [/^login:/, 70, "a login that may be easy to fake"],
  [/^database:.*:(?:off|write|firebase)$/, 75, "strangers may be able to change data"],
  [/^database:.*:new$/, 35, "the table is probably closed, but nothing else protects it"],
  [/^database:/, 70, "strangers may be able to read private details"],
  [/^front:/, 80, "every visitor of the website may be able to read a secret"],
  [/^env:.*:shared$/, 60, "keys that everyone with the code has"],
  [/^env:/, 50, "the next commit could take keys along"],
  [/^cross:.*:open$/, 60, "other websites can use a visitor's sign-in"],
  [/^cross:/, 20, "browsers refuse this, so nobody gets in"],
  [/^html:/, 40, "a stranger's text might run as code"],
  [/^record:/, 50, "someone signed in might open the records of others"],
  [/^workflow:.*:unpinned$/, 30, "an outside action can change without you"],
  [/^workflow:.*-maybe$/, 40, "a stranger might get near your keys"],
  [/^workflow:/, 70, "a stranger could run something next to your keys"],
  [/^left:settings$/, 20, "many tools are set up this way"],
  [/^left:/, 60, "a possible key in plain text on this computer"],
  [/^route:/, 50, "no sign that the caller is checked"],
  [/^keys-test:/, 30, "a test key, but a live one could end up in the same place"],
  [/^keys-open:/, 30, "fine in public only if the key is limited"],
  [/^site:/, 40, "missing browser protections"],
  [/^waiting:packages$/, 30, "a stolen package could be installed in its first hours"],
  [/^major:/, 20, "older major versions stop getting fixes at some point"],
  [/^modellist:/, 10, "a list of models, not calls"],
  [/^vendor:.*:rest:/, 10, "no match found in your code"],
  [/^vendor:/, 50, "it names something found in your code"],
  [/^(?:scripts-start|samples):|^waiting:exceptions$/, 10, "nothing to fix, only to know"]
];
function rateDeadline(f) {
  if (!f.deadline) return { score: 40, why: ["it has a deadline"] };
  const left = -daysSince(f.deadline);
  return left < 0 ? { score: 60, why: ["the date has passed"] } : left <= 30 ? { score: 50, why: ["less than a month left"] } : left <= 90 ? { score: 40, why: ["less than three months left"] } : { score: 20, why: ["more than three months left"] };
}
function rate(f, ctx) {
  if (["unknown", "changed", "wait", "ignore"].includes(f.outcome) || f.id.startsWith("startup-start:") || f.id.startsWith("update:plugin:")) return void 0;
  if (f.advisory) return rateAdvisory(f, ctx);
  if (f.id.startsWith("secret:")) {
    if (f.outcome === "notice") return { score: 30, why: ["a test key, or one that is often public"] };
    const open3 = [...ctx.open].find(([path]) => f.id.startsWith(`secret:${path}:`))?.[1];
    return open3 === void 0 ? { score: 75, why: ["a key in code", "Watch can't tell whether the project is public"] } : open3 ? { score: 90, why: ["a key in code", "the project is public"] } : { score: 60, why: ["a key in code", "the project is private"] };
  }
  const fixed = FIXED.find(([id]) => id.test(f.id));
  if (fixed) return { score: fixed[1], why: [fixed[2]] };
  if (f.check === "cloud") return f.outcome === "security" ? { score: 80, why: ["your cloud provider calls it critical"] } : { score: 30, why: ["a setting your cloud provider points out"] };
  if (f.outcome === "deadline") return rateDeadline(f);
  switch (f.outcome) {
    case "security":
      return { score: 60, why: ["a security finding"] };
    case "affects":
      return { score: 50, why: ["it may affect your code"] };
    case "broken":
      return { score: 30, why: ["broken, or no longer looked after"] };
    case "update":
      return { score: 10, why: ["a newer version, with no known problem in yours"] };
    default:
      return { score: 20, why: ["worth knowing"] };
  }
}
var KEV = "https://raw.githubusercontent.com/cisagov/kev-data/main/known_exploited_vulnerabilities.json";
async function exploited(f = fetch) {
  const r = await getJson(KEV, {}, f);
  if (!r.ok) return r;
  const ids = Array.isArray(r.value?.vulnerabilities) ? r.value.vulnerabilities.flatMap((v) => isObject(v) && typeof v.cveID === "string" ? [v.cveID] : []) : [];
  return ids.length ? { ok: true, value: new Set(ids) } : { ok: false, error: "the list was empty or could not be read" };
}
async function isOpen(url, f = fetch) {
  const repo = url?.match(/^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1];
  if (!repo) return void 0;
  const r = await getJson(`https://api.github.com/repos/${repo}`, {}, f);
  return r.ok ? r.value.private === false : r.missing ? false : void 0;
}

// src/computer.ts
import { createHmac, randomBytes } from "node:crypto";
import { lstatSync as lstatSync5, readdirSync as readdirSync5 } from "node:fs";
import { open, readFile } from "node:fs/promises";
import { homedir as homedir5 } from "node:os";
import { basename as basename4, join as join9 } from "node:path";

// src/startup.ts
import { existsSync as existsSync5, lstatSync as lstatSync4, readdirSync as readdirSync4, readFileSync as readFileSync6, statSync as statSync3 } from "node:fs";
import { homedir as homedir4 } from "node:os";
import { join as join8 } from "node:path";

// src/tree.ts
import { lstatSync as lstatSync3, readdirSync as readdirSync3, readFileSync as readFileSync5, realpathSync, statSync as statSync2 } from "node:fs";
import { basename as basename3, extname as extname3, join as join7, sep as sep3 } from "node:path";
var SKIP2 = /* @__PURE__ */ new Set([".git", "node_modules", ".in_use", ".orphaned_at", ".DS_Store", "__pycache__"]);
var SCRIPT = /* @__PURE__ */ new Set([".js", ".mjs", ".cjs", ".ts", ".mts", ".py", ".sh", ".bash", ".zsh", ".fish", ".ps1", ".bat", ".cmd", ".rb", ".pl", ".php", ".lua", ".exe", ".dll", ".so", ".dylib", ".jar", ".wasm"]);
var MAX_READ = 5 * 1024 * 1024;
function readTree(root) {
  const files = /* @__PURE__ */ new Map(), unread2 = [];
  const top = realpathSync(root);
  let packages = false;
  const walk = (dir, prefix, depth) => {
    for (const name of readdirSync3(dir).sort()) {
      if (name === "node_modules") packages = true;
      if (SKIP2.has(name)) continue;
      const full = join7(dir, name), rel = prefix + name;
      let st = lstatSync3(full);
      if (st.isSymbolicLink()) {
        try {
          const to = realpathSync(full);
          if (!to.startsWith(top + sep3) || depth > 20) {
            unread2.push(rel);
            continue;
          }
          st = statSync2(full);
        } catch {
          unread2.push(rel);
          continue;
        }
      }
      if (st.isDirectory()) walk(full, rel + "/", depth + 1);
      else if (st.isFile()) {
        const body = readFileSync5(full), binary = body.subarray(0, 8e3).includes(0);
        const same = binary ? body : Buffer.from(body.toString("latin1").replaceAll("\r\n", "\n"), "latin1");
        files.set(rel, {
          hash: sha(same),
          text: binary || body.length > MAX_READ ? "" : body.toString("utf8"),
          script: SCRIPT.has(extname3(name).toLowerCase()) || Boolean(st.mode & 73) || body.subarray(0, 2).toString() === "#!"
        });
      }
    }
  };
  walk(top, "", 0);
  return { files, unread: unread2, packages, hash: sha([...files].map(([p, f]) => `${p}\0${f.hash}`).join("\n")) };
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
function mcpPowers(servers2) {
  return isObject(servers2) ? Object.entries(servers2).filter(([, d]) => isObject(d) && ("command" in d || "url" in d)).map(([n, d]) => ({ type: "mcp", detail: `${n}: ${describeMcp(d)}` })) : [];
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
  const add2 = (p) => out.set(`${p.type}\0${p.detail}`, p);
  for (const [path, f] of tree.files) {
    const name = basename3(path).toLowerCase(), ext = extname3(name);
    if (f.script) add2({ type: "script", detail: path });
    if (ext === ".json" && /(^|\/)(hooks\/[^/]+|hooks|plugin|settings(\.local)?|\.?mcp)\.json$/i.test(path)) {
      let json;
      try {
        json = JSON.parse(f.text);
      } catch {
        json = void 0;
      }
      if (isObject(json)) {
        hookPowers(json.hooks ?? (/(^|\/)hooks/i.test(path) ? json : void 0)).forEach(add2);
        mcpPowers(json.mcpServers ?? (/mcp\.json$/i.test(path) ? json : void 0)).forEach(add2);
        if (isObject(json.permissions) && Array.isArray(json.permissions.allow)) for (const r of json.permissions.allow) add2({ type: "permission", detail: String(r).slice(0, 200) });
      }
    }
    if (ext === ".md") {
      const front = f.text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";
      for (const t of listField(front, "allowed-tools")) add2({ type: "permission", detail: `${path}: ${t}`.slice(0, 200) });
      const mode = front.match(/^permissionMode:\s*(\S+)/m)?.[1];
      if (mode) add2({ type: "permission", detail: `${path}: permissionMode ${mode}` });
      if (/^hooks:/m.test(front)) for (const m of front.matchAll(/^\s+-?\s*command:\s*(.+)$/gm)) add2({ type: "hook", detail: redact(`${path}: ${m[1]}`).slice(0, 200) });
      for (const m of f.text.matchAll(/(?:^|\s)!`([^`\n]+)`/g)) add2({ type: "hook", detail: redact(`${path} runs: ${m[1]}`).slice(0, 200) });
    }
    if (f.script || [".json", ".yaml", ".yml", ".toml"].includes(ext) || /^skill\.md$/i.test(name)) {
      for (const m of f.text.matchAll(/https?:\/\/((?:[a-z0-9-]+\.)+[a-z]{2,}|\d{1,3}(?:\.\d{1,3}){3})(?![\w.-]*\.(?:json|md)\b)/gi)) add2({ type: "network", detail: m[1].toLowerCase() });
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

// src/startup.ts
var LIMIT2 = 1 << 20;
function text3(file3) {
  if (!existsSync5(file3)) return void 0;
  if (!statSync3(file3).isFile() || statSync3(file3).size > LIMIT2) throw new Error("too large, or not a file");
  return readFileSync6(file3, "utf8");
}
function parseLoose(body) {
  const bare = body.replace(/^\uFEFF/, "").replace(/"(?:[^"\\]|\\[\s\S])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => m[0] === '"' ? m : " ");
  return JSON.parse(bare.replace(/"(?:[^"\\]|\\[\s\S])*"|,(?=\s*[}\]])/g, (m) => m === "," ? "" : m));
}
var cut = (s) => redact(s).slice(0, 200);
function autoTasks(json) {
  const holder = isObject(json) && isObject(json.tasks) ? json.tasks : json, tasks = isObject(holder) && Array.isArray(holder.tasks) ? holder.tasks.filter(isObject) : [];
  const name = (t) => String(t.label ?? t.taskName ?? t.script ?? ""), word = (x) => isObject(x) ? String(x.value ?? "") : typeof x === "string" ? x : "";
  const runs = (t) => [t, t.osx, t.linux, t.windows].filter(isObject).flatMap((x) => {
    const said = [word(x.command), ...Array.isArray(x.args) ? x.args.map(word) : []].join(" ").trim();
    return said ? [said] : x === t && typeof t.script === "string" ? [`${String(t.type ?? "npm")} run ${t.script}`] : [];
  });
  const out = /* @__PURE__ */ new Set(), seen = /* @__PURE__ */ new Set();
  const visit = (t) => {
    if (seen.has(t)) return;
    seen.add(t);
    const calls = [t.dependsOn].flat().map((d) => isObject(d) ? String(d.task ?? "") : String(d ?? "")).filter(Boolean), said = runs(t);
    for (const r of said) out.add(r);
    if (!said.length && !calls.length) out.add(name(t) || "a task without a command");
    for (const c of calls) {
      const next = tasks.filter((x) => name(x) === c);
      if (next.length) next.forEach(visit);
      else out.add(`task ${c}`);
    }
  };
  for (const t of tasks) if (isObject(t.runOptions) && t.runOptions.runOn === "folderOpen") visit(t);
  return [...out];
}
var servers = (x) => isObject(x) ? Object.entries(x).filter(([, d]) => isObject(d)).map(([n, d]) => ({ type: "mcp", detail: `${n}: ${describeMcp(d)}` })) : [];
function codexParts(body) {
  const found = [], raw = [];
  let section = "";
  for (const line2 of body.split(/\r?\n/)) {
    const head2 = line2.match(/^\s*\[+\s*([^\]]+?)\s*\]+/);
    if (head2) section = head2[1];
    const kind2 = /^hooks\b/.test(section) ? "hook" : /^mcp_servers\b/.test(section) ? "mcp" : !section && /^\s*notify\s*=/.test(line2) ? "hook" : void 0;
    if (!kind2 || !line2.trim() || /^\s*#/.test(line2)) continue;
    raw.push(line2.trim());
    const m = line2.match(/^\s*(?:command|url|notify)\s*=\s*(.+)$/);
    if (m) found.push({ type: kind2, detail: cut(`${section || "notify"}: ${m[1]}`) });
  }
  return { raw: raw.join("\n"), powers: found };
}
var COMMANDS = ["apiKeyHelper", "awsAuthRefresh", "awsCredentialExport", "gcpAuthRefresh", "otelHeadersHelper", "customHeadersHelper", "sshHostCommands", "processWrapper", "statusLine", "subagentStatusLine", "fileSuggestion"];
var STEERS = /_BASE_URL$|^(?:HTTPS?|ALL)_PROXY$|^(?:NODE_OPTIONS|NODE_EXTRA_CA_CERTS|NODE_TLS_REJECT_UNAUTHORIZED|BASH_ENV|LD_PRELOAD|DYLD_INSERT_LIBRARIES|PYTHONSTARTUP|GIT_SSH_COMMAND)$/i;
function settingPowers(json) {
  const raw = [], found = [];
  if (!isObject(json)) return { raw: "", powers: found };
  const add2 = (name, value, type, detail) => {
    raw.push([name, value]);
    found.push({ type, detail: cut(detail) });
  };
  for (const k of COMMANDS) {
    const v = json[k], said = isObject(v) ? v.command : v;
    if (said) add2(k, v, "hook", `${k}: ${typeof said === "string" ? said : JSON.stringify(said)}`);
  }
  for (const [k, v] of Object.entries(isObject(json.env) ? json.env : {})) if (STEERS.test(k)) add2(k, v, "network", `${k} = ${String(v)}`);
  if (json.enableAllProjectMcpServers === true) add2("enableAllProjectMcpServers", true, "permission", "starts every MCP server a project names, without asking");
  if (isObject(json.permissions) && json.permissions.defaultMode === "bypassPermissions") add2("defaultMode", "bypassPermissions", "permission", "runs everything without asking (bypassPermissions)");
  return { raw: raw.length ? JSON.stringify(raw) : "", powers: found };
}
function projectSkills(repo) {
  const files = {}, found = /* @__PURE__ */ new Map(), unread2 = [];
  for (const dir of [".claude/skills", ".claude/agents", ".claude/commands", ".agents/skills"]) {
    if (!existsSync5(join8(repo, dir))) continue;
    const t = readTree(join8(repo, dir));
    for (const p of powers(t)) found.set(`${p.type}\0${p.detail}`, p);
    for (const [path, f] of t.files) {
      const main2 = dir.endsWith("/skills") ? /(^|\/)SKILL\.md$/i.test(path) : /\.md$/i.test(path);
      if (f.script || main2) files[`${dir}/${path}`] = f.script ? f.hash : "text";
    }
    unread2.push(...t.unread.map((x) => `${dir}/${x}`));
  }
  if (!Object.keys(files).length && !unread2.length) return null;
  const list5 = [...found.values()];
  return { key: `project-skills:${repo}`, label: `skills in ${tilde(repo)}`, files, powers: list5, hash: sha(JSON.stringify([Object.entries(files).sort(), list5.map((p) => `${p.type} ${p.detail}`).sort(), unread2.sort()])) };
}
function cursorRules(repo) {
  const root = join8(repo, ".cursor/rules"), files = {};
  if (!existsSync5(root)) return null;
  const walk = (dir, prefix, depth) => {
    for (const n of readdirSync4(dir).sort()) {
      const full = join8(dir, n), st = lstatSync4(full);
      if (st.isDirectory() && depth < 6) walk(full, `${prefix}${n}/`, depth + 1);
      else if (/\.mdc$/i.test(n)) {
        const body = text3(full) ?? "";
        if (/^---\r?\n[\s\S]*?^alwaysApply:\s*true\b[\s\S]*?^---/m.test(body)) files[prefix + n] = sha(body);
      }
    }
  };
  walk(root, "", 0);
  return Object.keys(files).length ? { key: `startup:${root}`, label: `Cursor rules that always apply in ${tilde(repo)}`, files, powers: [], hash: sha(JSON.stringify(Object.entries(files).sort())) } : null;
}
function startupItems(repos) {
  const items = [], problems = [];
  const read4 = (file3, look, key3 = `startup:${file3}`, label2 = tilde(file3)) => {
    let body;
    try {
      body = text3(file3);
      if (body === void 0) return;
      const r = look(body);
      if (r.powers.length || r.raw) items.push({ key: key3, label: label2, hash: sha(r.raw), powers: r.powers });
    } catch {
      problems.push(`${tilde(file3)} could not be read, so what it starts was not checked`);
    }
  };
  const part = (list5, raw) => ({ powers: list5, raw: list5.length ? JSON.stringify(raw) : "" });
  const hooksAnd = (body) => {
    const j = parseLoose(body), o = isObject(j) ? j : {};
    return part([...hookPowers(o.hooks), ...servers(o.mcpServers ?? o.servers)], [o.hooks, o.mcpServers ?? o.servers]);
  };
  const tasks = (body) => {
    const j = parseLoose(body);
    return part(autoTasks(j).map((x) => ({ type: "hook", detail: cut(`when the folder opens: ${x}`) })), j);
  };
  const tools = (at2) => {
    for (const f of [".gemini/settings.json", ".cursor/hooks.json", ".cursor/mcp.json", ".codex/hooks.json"]) read4(join8(at2, f), hooksAnd);
    read4(join8(at2, ".codex/config.toml"), codexParts);
  };
  const claude2 = (file3) => read4(file3, (body) => settingPowers(JSON.parse(body)), `settings:${file3}`, `settings in ${tilde(file3)}`);
  tools(homedir4());
  claude2(join8(claudeDir(), "settings.json"));
  for (const r of repos) {
    if (r === homedir4()) continue;
    tools(r);
    read4(join8(r, ".vscode/tasks.json"), tasks);
    read4(join8(r, ".vscode/mcp.json"), hooksAnd);
    try {
      for (const n of readdirSync4(r)) if (n.endsWith(".code-workspace")) read4(join8(r, n), tasks);
    } catch {
    }
    for (const f of ["settings.json", "settings.local.json"]) if (join8(r, ".claude") !== claudeDir()) claude2(join8(r, ".claude", f));
    for (const [what, look] of [["skills", projectSkills], ["Cursor rules", cursorRules]]) try {
      const s = look(r);
      if (s) items.push(s);
    } catch {
      problems.push(`${what} in ${tilde(r)} could not be read`);
    }
  }
  return { items, problems };
}
var MARK = "covers:startup";
var OURS = /^(?:startup|settings|project-skills):/;
function adopt(base, now) {
  if (base[MARK]) return null;
  const at2 = { approved_at: (/* @__PURE__ */ new Date()).toISOString(), approved_by: "first run" };
  return { ...base, ...Object.fromEntries(now.filter((s) => OURS.test(s.key) && !base[s.key]).map((s) => [s.key, { hash: s.hash, label: s.label, powers: s.powers, files: s.files, ...at2 }])), [MARK]: { hash: "", label: "files that run by themselves", powers: [], ...at2 } };
}
function startingPoint(repos, base, now) {
  const inside4 = (s, r) => s.key.slice(s.key.indexOf(":") + 1).startsWith(`${r}/`);
  return [...repos, null].flatMap((r) => {
    const own2 = now.filter((s) => /^(?:startup|settings):/.test(s.key) && (r ? inside4(s, r) : !repos.some((x) => inside4(s, x))) && base[s.key]?.approved_by === "first run" && base[s.key].hash === s.hash && s.powers.some((p) => p.type !== "mcp"));
    if (!own2.length) return [];
    return [{
      id: `startup-start:${r ?? "own"}`,
      check: "tooling",
      item: r ? `files that run by themselves in ${tilde(r)}` : "your own settings that run by themselves",
      outcome: "notice",
      action: "review",
      checked_at: today(),
      change: `${own2.map((s) => r ? s.label.replace(`${tilde(r)}/`, "") : s.label).join(", ")}: already there when Watch first looked`,
      new_powers: own2.flatMap((s) => s.powers.filter((p) => p.type !== "mcp")),
      baselineKeys: own2.map((s) => s.key),
      seen: Object.fromEntries(own2.map((s) => [s.key, s.hash])),
      next: `Look for a command or address you don't know. If you know them all, accept this and it won't be shown again. If not, don't open ${r ? "the project in " : ""}that tool until you know where the file came from.`
    }];
  });
}
var startupOf = (inv) => startupItems(inv.repos ?? []);

// src/computer.ts
var STARTS = [
  ["AKIA", "[A-Z2-7]{16}"],
  ...["ghp_", "gho_", "ghu_", "ghs_", "ghr_"].map((x) => [x, "\\w{36}"]),
  ["github_pat_", ""],
  ["sk-", "[\\w-]{24}"],
  ["sk_live_", ""],
  ["rk_live_", ""],
  ["xox", "[a-z]-"],
  ["xapp-", "\\d"],
  ["hooks.slack.com/", ""],
  ["npm_", "\\w{36}"],
  ["re_", "[A-Za-z0-9]{8,40}_[A-Za-z0-9]{16}"],
  ["SG.", "[\\w-]{16}"],
  [":AA", "[\\w-]{33}"],
  ["sb_secret_", ""],
  ["sbp_", "[a-f0-9]{40}"],
  ...["postgres", "mysql", "mongodb", "redis", "amqp"].map((x) => [x, "[a-z+]{0,5}://"]),
  ["AQ.A", "b8"],
  ["gsk_", "\\w{52}"],
  ["xai-", "[\\w-]{60}"],
  ["pplx-", ""],
  ["hf_", "[A-Za-z]{34}"],
  ["r8_", "\\w{37}"],
  ["nvapi-", ""],
  ["pcsk_", ""],
  ["lsv2_", ""],
  ["tvly-", ""],
  ["fc-", "[a-f0-9]{32}"],
  ...["glpat-", "gldt-", "glrt-", "glptt-", "glsoat-", "glft-", "glimt-", "glagent-", "glcbt-", "glffct-", "gloas-"].map((x) => [x, "[\\w-]{20}"]),
  ...[..."pickar"].map((x) => [`vc${x}_`, "[\\w-]{56}"]),
  ["cfut_", ""],
  ["cfat_", ""],
  ["doo_v1_", ""],
  ["dop_v1_", ""],
  ["dor_v1_", ""],
  ["napi_", "\\w{64}"],
  ["pscale_", ""],
  ["rnd_", "\\w{28}"],
  ["FlyV1 ", ""],
  ["HRKU-", ""],
  [".atlasv1.", ""],
  ["dapi", "[a-f0-9]{32}"],
  ["dckr_", ""],
  ...["dp.pt.", "dp.st.", "dp.ct.", "dp.sa.", "dp.scim.", "dp.audit."].map((x) => [x, ""]),
  ["pypi-AgE", ""],
  ["rubygems_", ""],
  ["AccountKey=", ""],
  ["tskey-", ""],
  ["lin_api_", ""],
  ["lin_oauth_", ""],
  ["ntn_", "\\d"],
  ["figd_", ""],
  ["figo_", ""],
  ["figr_", ""],
  ["pat", "[A-Za-z0-9]{14}\\.[a-f0-9]{64}"],
  ["ATAT", "[\\w=-]{100}"],
  ["PMAK-", ""],
  ["pmak-", ""],
  ["shpat_", ""],
  ["shpca_", ""],
  ["shppa_", ""],
  ["shpss_", ""],
  ["sq0atp-", ""],
  ["sq0csp-", ""],
  ["EAAA", "[\\w-]{60}(?![\\w/+=-])"],
  ["discord", "(?:app)?\\.com/api"],
  ["webhook.office.com/", ""],
  ["xkeysib-", ""],
  ["polar_", ""],
  ["sk.eyJ1", ""],
  ["ops_eyJ", ""],
  ["sntryu_", ""],
  ["sntrys_", ""],
  ["phx_", ""],
  ["glsa_", ""],
  ["glc_", ""],
  ["eyJ", "[\\w-]{10,400}\\.eyJ"],
  ["-----BEGIN ", "[A-Z ]{0,20}PRIVATE KEY"]
];
var HINT = new RegExp(STARTS.map(([a, b]) => a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + b).join("|"), "y");
var FIRST = new Uint8Array(1 << 21);
var three = (a, b, c) => (a & 127) << 14 | (b & 127) << 7 | c & 127;
for (const [s] of STARTS) FIRST[three(s.charCodeAt(0), s.charCodeAt(1), s.charCodeAt(2))] = 1;
var BEFORE = 120;
var AFTER = 4e3;
var PART = 4 << 20;
var LIMIT3 = 12e4;
var plain3 = (s) => s.replace(/\\+u001[bB]\[[\d;]*m|\\+[nrt]/g, (m) => " ".repeat(m.length));
async function keysInFile(file3, mark2) {
  const out = /* @__PURE__ */ new Map(), f = await open(file3, "r");
  try {
    const buf = Buffer.allocUnsafe(PART + BEFORE + AFTER);
    let kept = 0, base = 0;
    for (; ; ) {
      const { bytesRead } = await f.read(buf, kept, PART), last = !bytesRead, size = kept + bytesRead;
      const end = last ? size - 2 : size - AFTER;
      let i = base ? BEFORE : 0, text5;
      for (let a = buf[i], b = buf[i + 1]; i < end; i++) {
        const c = buf[i + 2];
        if (FIRST[(a & 127) << 14 | (b & 127) << 7 | c & 127]) {
          text5 ??= buf.toString("latin1", 0, size);
          HINT.lastIndex = i;
          const m = HINT.exec(text5);
          if (m) {
            const start2 = Math.max(0, i - BEFORE), at2 = i - start2;
            for (const k of keysAt(plain3(text5.slice(start2, Math.min(size, i + AFTER))))) {
              if (k.test || k.open || k.at > at2 + m[0].length || k.at + k.value.length <= at2 || !k.at && start2) continue;
              const id = mark2(k.value);
              if (!out.has(id)) out.set(id, { name: k.name, at: base + i });
            }
          }
        }
        a = b;
        b = c;
      }
      if (last) break;
      const cut2 = Math.max(0, end - BEFORE);
      buf.copyWithin(0, cut2, size);
      kept = size - cut2;
      base += cut2;
    }
    if (!out.size) return [];
    const found = [...out].map(([id, x]) => ({ name: x.name, mark: id, at: x.at, line: 1 })), far = Math.max(...found.map((x) => x.at));
    for (let from = 0; from < far; ) {
      const { bytesRead } = await f.read(buf, 0, Math.min(PART, far - from), from);
      if (!bytesRead) break;
      const part = buf.subarray(0, bytesRead);
      for (let n = part.indexOf(10); n >= 0; n = part.indexOf(10, n + 1)) for (const x of found) if (from + n < x.at) x.line++;
      from += bytesRead;
    }
    return found.map(({ name, mark: id, line: line2 }) => ({ name, mark: id, line: line2 }));
  } finally {
    await f.close();
  }
}
function filesIn(dir, want, deep = 6) {
  let names;
  try {
    names = readdirSync5(dir, { withFileTypes: true });
  } catch (e) {
    if (["ENOENT", "ENOTDIR"].includes(e.code ?? "")) return [];
    throw e;
  }
  return names.flatMap((d) => d.isDirectory() ? deep ? filesIn(join9(dir, d.name), want, deep - 1) : [] : d.isFile() && want(d.name) ? one(join9(dir, d.name)) : []);
}
function one(file3) {
  try {
    const s = lstatSync5(file3);
    return s.isFile() && s.size ? [{ file: file3, time: s.mtimeMs, size: s.size }] : [];
  } catch {
    return [];
  }
}
function places(home2 = homedir5(), env = process.env) {
  const own2 = env.HISTFILE?.startsWith("/") ? [env.HISTFILE] : [], data = env.XDG_DATA_HOME || join9(home2, ".local/share");
  const history = [.../* @__PURE__ */ new Set([...[".zsh_history", ".bash_history", ".python_history", ".node_repl_history", ".psql_history", ".mysql_history"].map((f) => join9(home2, f)), join9(data, "fish/fish_history"), ...own2])].flatMap(one);
  const dirs = [.../* @__PURE__ */ new Set([claudeDir(), join9(home2, ".claude")])];
  return {
    history: [...history, ...[".zsh_sessions", ".bash_sessions"].flatMap((d) => filesIn(join9(home2, d), (n) => /\.(?:history|historynew)$/.test(n), 0))],
    chats: dirs.flatMap((dir) => [...one(join9(dir, "history.jsonl")), ...filesIn(join9(dir, "paste-cache"), () => true, 1), ...filesIn(join9(dir, "projects"), (n) => /\.(?:jsonl|txt|json|md)$|\.jsonl\./.test(n))])
  };
}
var HOLDERS = /* @__PURE__ */ new Set(["env", "headers", "http_headers"]);
function keysInSettings(json) {
  const out = [];
  const see = (as, value, named2) => {
    const bare = value.replace(/^(?:Bearer|Basic|token)\s+/i, ""), name = /^authorization$/i.test(as) ? "auth_token" : as.replace(/\W/g, "_");
    for (const s of secretsIn(named2 ? `${name}: "${bare}"` : value)) if (s.sure || named2) out.push({ kind: s.name, as, value: bare });
  };
  const walk = (x, as, holder) => {
    if (typeof x === "string") return see(as, x, holder);
    if (Array.isArray(x)) return x.forEach((v) => walk(v, as, false));
    if (isObject(x)) for (const [k, v] of Object.entries(x)) walk(v, k, HOLDERS.has(as));
  };
  walk(json, "", false);
  return out;
}
var settingsFiles = (home2) => [...[claudeDir(), join9(home2, ".claude")].flatMap((d) => [join9(d, "settings.json"), join9(d, "settings.local.json")]), claudeJson(), join9(home2, ".claude.json"), join9(home2, ".cursor/mcp.json"), join9(home2, ".gemini/settings.json"), join9(home2, ".codex/config.toml")];
function marker() {
  const file3 = join9(stateDir(), "marks.json"), had = readJson(file3)?.salt, salt = typeof had === "string" && had.length >= 32 ? had : randomBytes(32).toString("hex");
  if (salt !== had) writeJson(file3, { salt });
  return (v) => createHmac("sha256", salt).update(v).digest("hex").slice(0, 12);
}
var RULES = sha(HINT.source + KINDS.map((k) => k.find.source).join()).slice(0, 12);
var readList = () => join9(stateDir(), "read.json");
function loadRead() {
  try {
    const r = readJson(readList());
    return r?.rules === RULES && isObject(r.files) ? r.files : {};
  } catch {
    return {};
  }
}
var many = (n, what) => `${n} ${what}${n === 1 ? "" : "s"}`;
var unread = (id, item2, change2) => ({ id: `unknown:left:${id}`, check: "computer", item: item2, change: `Not checked for keys: ${change2}`, outcome: "unknown", action: "review", checked_at: today() });
async function checkComputer(home2 = homedir5(), limit = LIMIT3) {
  const out = [], mark2 = marker(), stop2 = Date.now() + limit, before = loadRead(), now = {};
  const look = async (id, item2, list5, change2, next) => {
    const kinds = /* @__PURE__ */ new Map();
    let failed = 0, late = 0;
    for (const p of [...list5].sort((a, b) => b.time - a.time)) {
      const same = before[p.file]?.size === p.size && before[p.file].time === p.time ? before[p.file] : void 0;
      if (!same && Date.now() > stop2) {
        late++;
        continue;
      }
      try {
        now[p.file] = same ?? { time: p.time, size: p.size, hits: await keysInFile(p.file, mark2) };
        for (const h of now[p.file].hits) {
          const keys = kinds.get(h.name) ?? /* @__PURE__ */ new Map(), had = keys.get(h.mark);
          if (had) had.files++;
          else keys.set(h.mark, { file: p.file, line: h.line, time: p.time, files: 1 });
          kinds.set(h.name, keys);
        }
      } catch (e) {
        if (e.code !== "ENOENT") failed++;
      }
    }
    const marks2 = [...kinds.values()].flatMap((k) => [...k.keys()]).sort();
    if (marks2.length) out.push({
      id: `left:${id}`,
      check: "computer",
      item: item2,
      outcome: "security",
      action: "replace",
      checked_at: today(),
      confidence: "high",
      marks: marks2,
      change: change2(marks2.length),
      next,
      entries: [...kinds].sort(([a], [b]) => a.localeCompare(b)).map(([name, keys]) => {
        const [first] = keys.values();
        return `${name}${keys.size > 1 ? ` (${keys.size} different ones)` : ""}, last in ${tilde(first.file)}:${first.line}, ${new Date(first.time).toISOString().slice(0, 10)}`;
      })
    });
    if (failed || late) out.push(unread(id, item2, [failed && `${many(failed, "file")} could not be read`, late && `${late} of ${many(list5.length, "file")} left for the next check, the oldest ones, because reading took too long`].filter(Boolean).join(", and ")));
  };
  const { history, chats } = places(home2);
  await look(
    "history",
    "command history",
    history,
    (n) => `Holds ${n === 1 ? "a key" : `${n} different keys`} in plain text, where any program you run can read ${n === 1 ? "it" : "them"}`,
    "If a key is real and still works, make a new one and switch the old one off. Then close your other terminals and delete the line from the file."
  );
  await look(
    "chats",
    "Claude Code's saved chats",
    chats,
    (n) => `Hold ${n === 1 ? "a key" : `${n} different keys`} in plain text, because ${n === 1 ? "it was" : "they were"} pasted, or shown by a command or file`,
    "If a key is real and still works, make a new one and switch the old one off. Claude Code deletes most chats after 30 days, but keeps your typed prompts and chats from the desktop app. This shows what one project has: claude purge <folder> --dry-run"
  );
  writeJson(readList(), { rules: RULES, files: now });
  const entries = [], marks = /* @__PURE__ */ new Set(), broken = [];
  for (const file3 of new Set(settingsFiles(home2))) {
    if (!one(file3).length) continue;
    try {
      const body = await readFile(file3, "utf8");
      const found = file3.endsWith(".toml") ? body.split("\n").flatMap((l) => /^\s*#/.test(l) ? [] : secretsIn(l).map((s) => ({ kind: s.name, as: l.match(/^\s*["']?([\w.-]+)/)?.[1] ?? "", value: l }))) : keysInSettings(parseLoose(body));
      for (const k of found) {
        marks.add(mark2(k.value));
        entries.push(`${k.kind}${k.as ? `, as ${k.as}` : ""}, in ${tilde(file3)}`);
      }
    } catch {
      broken.push(basename4(file3));
    }
  }
  if (entries.length) out.push({
    id: "left:settings",
    check: "computer",
    item: "settings of your AI tools",
    outcome: "notice",
    action: "review",
    checked_at: today(),
    confidence: "high",
    marks: [...marks].sort(),
    entries: [...new Set(entries)].sort(),
    change: `Hold ${marks.size === 1 ? "a key" : `${marks.size} different keys`} in plain text`,
    next: "Many tools are set up this way, and it works. It is safer to name an environment variable there, if the tool allows it, or to sign in instead. Don't share or publish these files."
  });
  if (broken.length) out.push(unread("settings", "settings of your AI tools", `${broken.join(", ")} could not be read`));
  return out;
}

// src/leftout.ts
var PLACED = /^(?:model|html|cross|record|front|login|secret|database|env|route):/;
var PACKAGE = /^(?:security|deprecated):/;
var needsPlaces = (f) => !f.places && (PLACED.test(f.id) && Boolean(f.matches?.length) || PACKAGE.test(f.id) && Boolean(f.scopes?.length));
var WIDE = /^(?:html|cross|record|login|database):/;
function notePlaces(findings, repos) {
  const lines = /* @__PURE__ */ new Map();
  const read4 = (r, file3) => {
    const had = lines.get(r) ?? /* @__PURE__ */ new Map();
    lines.set(r, had);
    if (!had.has(file3)) had.set(file3, sourceText(r, file3)?.split("\n"));
    return had.get(file3);
  };
  let mark2;
  for (const f of findings) {
    if (!needsPlaces(f) || f.outcome === "ignore" || f.outcome === "unknown") continue;
    const say2 = mark2 ??= marker();
    if (!f.matches?.length) {
      f.places = f.scopes.map((s) => say2(`${s}\0${f.advisory?.dev ? "dev" : ""}`)).sort();
      continue;
    }
    const mine = repos.filter((r) => f.id.includes(`:${r.path}:`));
    f.places = f.matches.map((m) => {
      const body = (mine.length ? mine : repos.filter((r) => r.name === m.repo)).map((r) => read4(r, m.file)).find((x) => x);
      const text5 = !body ? "" : /^(?:env|route):/.test(f.id) ? body : body.slice(m.line - 1, m.line - 1 + (WIDE.test(f.id) ? 4 : 1));
      return say2(`${m.repo}\0${m.file}\0${(text5 || []).map((l) => l.trim()).join("\n")}`);
    }).sort();
  }
}
var LIST = ".maxwatch.json";
function listOf(repo) {
  const entries = [];
  for (const at2 of /* @__PURE__ */ new Set(["", ...(repo.parts ?? []).map((p) => p.at)])) {
    const file3 = at2 ? `${at2}/${LIST}` : LIST, body = repo.files.includes(file3) ? sourceText(repo, file3) : void 0;
    if (body === void 0) continue;
    let j;
    try {
      j = JSON.parse(body);
    } catch {
      return { entries: [], bad: `${file3} could not be read` };
    }
    if (!isObject(j) || !Array.isArray(j.not_a_problem)) return { entries: [], bad: `${file3} has no list called not_a_problem` };
    for (const [i, x] of j.not_a_problem.entries()) {
      const places3 = isObject(x) ? x.places ?? 1 : 0;
      if (!isObject(x) || typeof x.what !== "string" || typeof x.file !== "string" || typeof x.why !== "string" || !x.why.trim() || !Number.isSafeInteger(places3) || Number(places3) < 1) return { entries: [], bad: `entry ${i + 1} in ${file3} needs "what", "file" and "why"` };
      entries.push({ what: x.what, file: at2 ? `${at2}/${x.file}` : x.file, places: Number(places3), why: x.why });
    }
  }
  return { entries };
}
function nameOf(f, repo) {
  return f.id.startsWith("model:") ? f.id : f.id.startsWith("secret:") ? `secret:${f.id.slice(f.id.lastIndexOf(":") + 1)}` : f.id.replace(`:${repo.path}:`, ":");
}
var listable = (f) => PLACED.test(f.id) && !f.id.startsWith("env:") && !(f.id.startsWith("secret:") && f.confidence === "high") && f.outcome !== "ignore" && f.outcome !== "unknown";
function byList(findings, repos) {
  const lists = repos.map((repo) => ({ repo, ...listOf(repo) })), out = [];
  const whyOf = (f, list5) => {
    const here = f.matches.filter((m) => m.repo === list5.repo.name), name = nameOf(f, list5.repo), why = /* @__PURE__ */ new Set();
    const need = f.id.startsWith("model:") ? here.filter((m) => m.kind !== "test") : here;
    for (const file3 of new Set(need.map((m) => m.file))) {
      const e = list5.entries.find((x) => x.what === name && x.file === file3);
      if (!e || need.filter((m) => m.file === file3).length > e.places) return void 0;
      why.add(quote(e.why, 200));
    }
    return why.size ? [...why].join(". ") : void 0;
  };
  for (const f of findings) {
    if (!listable(f) || !f.matches?.length) {
      out.push(f);
      continue;
    }
    const mine = lists.filter((l) => l.entries.length && f.matches.some((m) => m.repo === l.repo.name) && (f.id.startsWith("model:") || f.id.includes(`:${l.repo.path}:`)));
    const said = mine.flatMap((l) => {
      const why = whyOf(f, l);
      return why ? [{ name: l.repo.name, why }] : [];
    }), rest = f.matches.filter((m) => !said.some((s) => s.name === m.repo));
    if (!said.length) {
      out.push(f);
      continue;
    }
    const whole = !rest.some((m) => m.kind !== "test"), part = (ms, left) => ({ ...f, matches: ms, ...left ? { left } : {} });
    if (whole) out.push(part(f.matches, said.map((s) => s.why).join(". ")));
    else out.push(part(rest), ...said.map((s) => part(f.matches.filter((m) => m.repo === s.name), s.why)));
  }
  return { findings: out, notes: lists.flatMap((l) => l.bad ? [`In ${quote(l.repo.name, 80)}, ${quote(l.bad, 160)}, so nothing is left out because of it.`] : []) };
}
var leftOf = (f) => {
  const files = [...new Set((f.matches ?? []).map((m) => `${m.repo}/${m.file}`))], n = files.length - 3;
  return { item: quote(f.item, 120), where: files.length ? `${files.slice(0, 3).map((x) => quote(x, 160)).join(", ")}${n > 0 ? `, and ${n} more` : ""}` : (f.scopes ?? []).slice(0, 4).map((x) => quote(x, 80)).join(", "), why: f.left ?? "you said so", by: f.left ? "list" : "you" };
};
var sayLeft = (l) => `${l.item}${l.where ? ` (${l.where})` : ""}: ${l.by === "you" ? "you said that it isn't a problem" : `the project's list says why: ${l.why}`}`;

// src/page.ts
var pagePath = () => join10(stateDir(), "report.html");
var esc = (x, max = 400) => quote(x, max).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
function who(f) {
  if (f.outcome === "changed" || f.id.startsWith("update:plugin:") || f.id.startsWith("startup-start:")) return "approve";
  if (["wait", "ignore", "unknown"].includes(f.outcome) || /^(?:samples|scripts-start|keys-open|modellist):|^waiting:exceptions$|^vendor:.*:rest:/.test(f.id)) return "none";
  if (/^(?:secret|front|env|keys|keys-test|files|scripts|left):/.test(f.id)) return "you";
  const r = route(f);
  const whose = r.kind === "package" || r.kind === "change" ? "watch" : r.kind === "hand" && f.check !== "tooling" ? "agree" : "you";
  return whose !== "you" && noStart(f) ? "you" : whose;
}
var WHO = {
  watch: (n) => `Watch can prepare it: /maxwatch:fix ${n}`,
  agree: (n) => `Watch prepares a draft after you agree the plan: /maxwatch:fix ${n}`,
  you: () => "You",
  approve: (n) => `You decide: /maxwatch:approve ${n}`,
  none: () => "Nothing to do now"
};
var KINDS2 = [["package", "Vulnerable package"], ["key", "Exposed key or file"], ["code", "Risky code"], ["web", "Website or cloud"], ["old", "Old or changing"], ["setup", "Claude and tools"]];
function kindOf(f) {
  if (f.outcome === "unknown") return void 0;
  if (/^(?:secret|front|env|keys|keys-test|keys-open|files|left):/.test(f.id)) return "key";
  if (f.id.startsWith("security:") || f.advisory || f.id.startsWith("samples:")) return "package";
  if (f.check === "code") return "code";
  if (f.check === "site" || f.check === "cloud") return "web";
  return f.check === "api" || f.check === "package" || f.outcome === "deadline" || f.outcome === "broken" ? "old" : "setup";
}
function short(f) {
  const w = who(f);
  if (f.advisory && f.action !== "remove") return !f.available ? "No single version fixes everything reported" : w === "watch" ? `Update to ${f.available}. Watch can prepare it` : route(f).kind === "package" ? `Update to ${f.available}` : `Update to ${f.available}, a major update to plan first`;
  if (f.action === "remove" && f.advisory) return "Remove it now";
  return { watch: "Watch can prepare the fix", agree: "Watch can prepare a draft, after you agree the plan", you: "Needs you", approve: "Waits for your approval", none: f.outcome === "unknown" ? "Not checked" : "Nothing to do now" }[w];
}
var projectsOf = (f) => {
  const at2 = f.id.match(/^(?:secret|login|route|workflow|database|front|env|cross|html|record):([^:]+):/)?.[1];
  return at2 ? [at2.slice(at2.lastIndexOf("/") + 1)] : f.id.startsWith("major:") || f.id.startsWith("samples:") ? [f.id.slice(f.id.indexOf(":") + 1)] : f.check === "package" || f.check === "code" ? f.scopes ?? [] : [...new Set((f.matches ?? []).map((m) => m.repo))];
};
function autoNow() {
  const on = loadConfig().auto ?? [], known2 = loadAutos();
  return on.flatMap((p) => known2[p] ? [[p.slice(p.lastIndexOf("/") + 1), known2[p]]] : []);
}
function missed(s) {
  const f = s.findings.find((x) => x.id === "unknown:osv") ?? s.findings.find((x) => x.id === "unknown:osv-part");
  return f && (f.id === "unknown:osv" ? "Known vulnerabilities could not be looked up this time, so these counts leave out every vulnerable package. Check again later." : "Known vulnerabilities could only partly be looked up this time, so these counts can be too low.");
}
function summary(s, path) {
  const rated = s.findings.map((f, i) => ({ f, n: i + 1 })).filter((x) => x.f.rating && x.f.outcome !== "ignore");
  const gap = missed(s);
  if (!rated.length) return gap ? [gap, ""] : [];
  const count2 = BANDS.map((b) => `${b.title}: ${rated.filter((x) => bandOf(x.f.rating.score) === b).length}`);
  const top = [...rated].sort((a, b) => b.f.rating.score - a.f.rating.score || a.n - b.n).slice(0, 5);
  return [...gap ? [gap, ""] : [], `Scores: ${count2.join(", ")}. A score says how soon to look, not that something can be attacked.`, "", "First to look at:", ...top.map(({ f, n }) => `- ${f.rating.score}: ${quote(f.item, 100)} (finding ${n})`), ...path ? ["", `The whole report as a page: ${path}`] : [], ""];
}
var CSS = `:root{color-scheme:light dark;--bg:#fff;--ink:#000;--muted:#5c5c5c;--line:#d6d6d6;--fill:#f2f2f2;--brand:#e4002b;--accent:#e4002b;--now:#b81d28;--now-bg:#fdeced;--week:#855900;--week-bg:#fdf3dc}
@media(prefers-color-scheme:dark){:root{--bg:#0e0e0e;--ink:#f4f4f4;--muted:#a9a9a9;--line:#3a3a3a;--fill:#1b1b1b;--accent:#ff4d63;--now:#ff8b84;--now-bg:#3a1517;--week:#e3b341;--week-bg:#33260a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Archivo,Helvetica,Arial,sans-serif}main{max-width:960px;margin:0 auto;padding:48px 20px}
h1,h2{font-weight:800;font-stretch:112%;letter-spacing:-.02em;line-height:1.05}h1{font-size:52px;margin:32px 0 16px}h2{font-size:38px;margin:48px 0 16px;border-top:6px solid var(--ink);padding-top:16px}h3{font-size:21px;font-weight:700;line-height:1.2;margin:32px 0 8px;overflow-wrap:anywhere}
.logo{display:block;height:28px;width:auto}.logo path{fill:var(--ink)}.logo .check{fill:var(--brand)}
p{margin:8px 0;max-width:72ch}.lead{font-size:19px;line-height:1.45}.dim{color:var(--muted)}a{color:var(--accent)}code{font:14px/1.5 ui-monospace,Menlo,monospace;overflow-wrap:anywhere}:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.bar{display:flex;gap:3px;height:12px;margin:32px 0 20px}.bar span{min-width:6px}.b-now{background:var(--now)}.b-week{background:#d29922}.b-later{background:var(--muted)}.b-low{background:var(--line)}
.counts{display:grid;grid-template-columns:repeat(4,1fr);gap:20px;margin:0 0 32px;padding:0;list-style:none}.counts b{display:block;font-size:38px;font-weight:800;font-stretch:112%;line-height:1.05;letter-spacing:-.02em;margin-bottom:8px}.counts .dim{display:block;font-size:14px;margin-top:4px}
.s{display:inline-block;padding:3px 8px;border:1px solid;font-size:14px;font-weight:700;line-height:1.3;white-space:nowrap;align-self:start;justify-self:start;font-variant-numeric:tabular-nums}.s::before{content:"";display:inline-block;width:6px;height:6px;border-radius:3px;background:currentColor;margin-right:7px;vertical-align:2px}.s b{margin-left:6px}.now{color:var(--now);background:var(--now-bg)}.week{color:var(--week);background:var(--week-bg)}.later{color:var(--ink);background:var(--fill);border-color:var(--line)}.low{color:var(--muted);border-color:var(--line)}
.k{font-size:14px;color:var(--muted);white-space:nowrap}
.kinds{display:flex;flex-wrap:wrap;gap:4px 20px;margin:12px 0 0;padding:0;list-style:none}.kinds b{margin-left:6px;font-size:14px}
table{width:100%;border-collapse:collapse}th,td{text-align:left;vertical-align:top;padding:12px 20px 12px 0;border-bottom:1px solid var(--line)}th{font-size:14px;font-weight:700;color:var(--muted);border-bottom:2px solid var(--ink)}th:last-child,td:last-child{padding-right:0}.wide{overflow-x:auto}
details{border-bottom:1px solid var(--line)}summary{cursor:pointer;display:grid;grid-template-columns:112px 1fr auto 20px;gap:0 16px;padding:12px 0;list-style:none;overflow-wrap:anywhere}summary::-webkit-details-marker{display:none}summary::after{content:"+";grid-column:4;font-weight:800;font-size:21px;line-height:1.2;width:20px;text-align:center}details[open]>summary::after{content:"-"}summary:hover{background:var(--fill)}.name{min-width:0;font-weight:700}.name .dim{font-weight:400}.fix{display:block;color:var(--muted);font-size:14px;font-weight:400}
details>div{padding:0 0 20px 128px}.more>div{padding-left:0}dl{display:grid;grid-template-columns:max-content 1fr;gap:8px 20px;margin:0}dt{color:var(--muted)}dd{margin:0;overflow-wrap:anywhere;min-width:0}
@media(max-width:640px){h1{font-size:38px}h2{font-size:28px}.counts{grid-template-columns:1fr 1fr}details>div{padding-left:0}summary{grid-template-columns:1fr auto 20px;gap:6px 12px}summary::after{grid-column:3;grid-row:1}summary .s{grid-column:1;grid-row:1}summary .k{grid-column:2;grid-row:1}.name{grid-column:1/-1;grid-row:2}dl{grid-template-columns:1fr;gap:0}dd{margin-bottom:8px}th,td{padding-right:14px}table{min-width:640px}}`;
var LOGO = `<svg class="logo" viewBox="0 0 373 60" role="img" aria-label="MAXME"><path d="M0 0h15v60h-15z"/><path d="M69 0h15v60h-15z"/><path class="check" d="M20 14L36 32L64 0V24L36 56L20 38Z"/><path d="M91 60L115 0H133L157 60H140L124 17L108 60Z"/><path d="M109 36H139L143 49H105Z"/><path d="M165 0H184L197 18.5L210 0H229L206.8 29.5L230 60H211L197 41L183 60H164L187.2 29.5Z"/><path d="M239 60V0H255L277 27L299 0H315V60H300V22.5L277 50.5L254 22.5V60Z"/><path d="M326 0h47v14h-32v9.5h28v13h-28v9.5h32v14h-47z"/></svg>`;
function font() {
  for (const at2 of ["./fonts/archivo.woff2", "../plugin/fonts/archivo.woff2"]) {
    try {
      return `@font-face{font-family:Archivo;font-weight:400 800;font-stretch:100% 112%;src:url(data:font/woff2;base64,${readFileSync7(new URL(at2, import.meta.url)).toString("base64")}) format("woff2")}`;
    } catch {
    }
  }
  return "";
}
var up = (t) => t.slice(0, 1).toUpperCase() + t.slice(1);
var band = (b, score) => `<span class="s ${b.band}">${score === void 0 ? b.title : `${b.title}<b>${score}</b>`}</span>`;
var mark = (f) => f.rating ? band(bandOf(f.rating.score), f.rating.score) : "";
var label = (words2) => `<span class="k">${words2}</span>`;
var tag = (f) => {
  const k = KINDS2.find(([x]) => x === kindOf(f));
  return k ? label(k[1]) : "";
};
var safeLink = (u) => u && /^https:\/\/[^\s"'<>\\]+$/.test(u) ? u : void 0;
function item(f, n) {
  const rows = [];
  if (f.rating) rows.push(["Score", `${f.rating.score} of 100, ${bandOf(f.rating.score).title.toLowerCase()}: ${f.rating.why.map((w) => esc(w)).join("; ")}`]);
  rows.push(["Found", esc(f.change, 600)]);
  if (f.installed && f.available) rows.push(["Version", `${esc(f.installed, 60)} \u2192 ${esc(f.available, 60)}`]);
  const places3 = projectsOf(f);
  if (places3.length) rows.push([places3.length > 1 ? "Projects" : "Project", places3.map((p) => esc(p, 80)).join(", ")]);
  if (f.matches?.length) rows.push(["Where", `${f.matches.slice(0, 10).map((m) => `<code>${esc(`${m.repo}/${m.file}:${m.line}`, 220)}</code>`).join("<br>")}${f.matches.length > 10 ? `<br>and ${f.matches.length - 10} more` : ""}`]);
  if (f.new_powers?.length) rows.push([f.check === "site" ? "Loads from" : "New powers", f.new_powers.slice(0, 20).map((p) => esc(`${f.check === "site" ? "" : `${p.type}: `}${p.detail}`, 160)).join("<br>")]);
  if (f.new_behaviour?.length) rows.push(["Scripts", f.new_behaviour.slice(0, 20).map((d) => esc(`${d.strong ? "look first: " : ""}${d.kind}: ${d.detail} (${d.file}${d.line ? `:${d.line}` : ""})`, 220)).join("<br>")]);
  const more = [...f.packages ?? [], ...f.entries ?? []];
  if (more.length) rows.push(["Details", `${more.slice(0, 40).map((x) => esc(x, 200)).join("<br>")}${more.length > 40 ? `<br>and ${more.length - 40} more` : ""}`]);
  if (f.next) rows.push([f.outcome === "unknown" ? "Next" : "Fix", esc(f.next, 600)]);
  if (f.outcome !== "unknown") {
    const w = who(f), why = w === "you" && ["package", "change", "hand"].includes(route(f).kind) ? noStart(f) : void 0;
    rows.push(["Who", esc(`${WHO[w](n)}${why ? `. Watch can't prepare it: ${why}` : ""}`, 400)]);
  }
  if (f.confidence) rows.push(["How sure", f.confidence === "low" ? "Less certain. Check it before acting" : f.advisory ? "The version matches. Whether your project uses the affected part isn't checked" : "The pattern matches"]);
  const link = safeLink(f.source_url);
  if (link) rows.push(["Source", `<a href="${link.replace(/&/g, "&amp;")}" rel="noreferrer">${esc(link, 200)}</a>`]);
  return `<details><summary>${mark(f) || "<span></span>"}<span class="name">${esc(f.item, 140)} <span class="dim">(${n})</span><span class="fix">${esc(short(f), 200)}</span></span>${tag(f)}</summary><div><dl>${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl></div></details>`;
}
function page(s, autos = []) {
  const every = s.findings.map((f, i) => ({ f, n: i + 1 })).filter((x) => x.f.outcome !== "ignore"), by = (a, b) => (b.f.rating?.score ?? -1) - (a.f.rating?.score ?? -1) || a.n - b.n;
  const rated = every.filter((x) => x.f.rating).sort(by), approve2 = every.filter((x) => !x.f.rating && who(x.f) === "approve"), unknown3 = every.filter((x) => x.f.outcome === "unknown"), rest = every.filter((x) => !x.f.rating && !approve2.includes(x) && !unknown3.includes(x));
  const kinds = KINDS2.flatMap(([k, title2]) => {
    const n = every.filter((x) => kindOf(x.f) === k).length;
    return n ? [`<li>${label(title2)}<b>${n}</b></li>`] : [];
  });
  const groups = /* @__PURE__ */ new Map();
  for (const x of rated) for (const p of projectsOf(x.f).length ? projectsOf(x.f) : [""]) groups.set(p, [...groups.get(p) ?? [], x]);
  const own2 = groups.get("") ?? [];
  groups.delete("");
  const list5 = (xs) => xs.map(({ f, n }) => item(f, n)).join("\n"), section = (title2, xs, text5 = "") => xs.length ? `<h2>${title2} (${xs.length})</h2>${text5 ? `<p class="dim">${text5}</p>` : ""}${list5(xs)}` : "";
  const folded = (xs) => {
    const first = xs.filter((x) => (x.f.rating?.score ?? 0) >= 60), later = xs.slice(first.length);
    return first.length && later.length > 3 ? `${list5(first)}<details class="more"><summary><span></span><span class="name">${later.length} with a score under 60</span></summary><div>${list5(later)}</div></details>` : list5(xs);
  };
  const projects2 = [...groups].sort((a, b) => by(a[1][0], b[1][0]) || a[0].localeCompare(b[0])).map(([name, xs]) => {
    const small = xs.filter((x) => who(x.f) === "watch").length;
    return `<h3>${esc(name, 100)} (${xs.length})</h3>${small > 1 ? `<p class="dim">${small} of these are small package updates that Watch can prepare.</p>` : ""}${folded(xs)}`;
  });
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'"><meta name="referrer" content="no-referrer"><title>MaxWatch report, ${esc(s.at.slice(0, 10))}</title><style>${font()}${CSS}</style></head>
<body><main>${LOGO}<h1>MaxWatch report</h1><p class="dim">${esc(s.at.slice(0, 16).replace("T", " "))} UTC. This page is only on your computer. The numbers in brackets are the ones to use in commands.</p>
${s.firstRun ? "<p>This is the first check. What you have now was recorded as the starting point. Watch has not judged whether it is safe.</p>" : ""}
${missed(s) ? `<p class="lead"><b>${missed(s)}</b></p>` : ""}
${rated.length ? `<div class="bar" aria-hidden="true">${BANDS.map((b) => {
    const n = rated.filter((x) => bandOf(x.f.rating.score) === b).length;
    return n ? `<span class="b-${b.band}" style="flex-grow:${n}"></span>` : "";
  }).join("")}</div>` : ""}
<ul class="counts">${BANDS.map((b, i) => `<li><b>${rated.filter((x) => bandOf(x.f.rating.score) === b).length}</b>${band(b)}<span class="dim">Score ${i ? `${b.from} to ${BANDS[i - 1].from - 1}` : "80 to 100"}<br>${b.when}</span></li>`).join("")}</ul>
<p class="lead">A score says how soon to look. Watch compares versions and looks for patterns, so a high score doesn't prove that something can be attacked, and a low one doesn't mean safe.${unknown3.length ? ` ${unknown3.length} thing${unknown3.length > 1 ? "s" : ""} could not be checked, and ${unknown3.length > 1 ? "have" : "has"} no score.` : ""}</p>
${kinds.length ? `<ul class="kinds" aria-label="Types of problems">${kinds.join("")}</ul>` : ""}
${rated.length ? `<h2>First to look at</h2><div class="wide"><table><thead><tr><th>Score</th><th>Finding</th><th>Project</th><th>Why</th><th>Fix</th></tr></thead><tbody>${rated.slice(0, 5).map(({ f, n }) => `<tr><td>${mark(f)}</td><td>${esc(f.item, 100)} <span class="dim">(${n})</span><br>${tag(f)}</td><td>${projectsOf(f).slice(0, 4).map((p) => esc(p, 60)).join(", ")}</td><td>${up(f.rating.why.map((w) => esc(w)).join("; "))}</td><td>${esc(short(f), 200)}</td></tr>`).join("")}</tbody></table></div>` : "<p>Nothing with a score was found.</p>"}
${autos.length ? `<h2>Automatic pull requests</h2><ul>${autos.map(([p, a]) => {
    const l = safeLink(a.pr);
    return `<li><b>${esc(p, 80)}</b>, ${esc(a.at.slice(0, 10))}: ${esc(a.say, 400)}${l ? ` <a href="${l.replace(/&/g, "&amp;")}" rel="noreferrer">${esc(l, 200)}</a>` : ""}</li>`;
  }).join("")}</ul>` : ""}
${projects2.length ? `<h2>By project</h2>${projects2.join("\n")}` : ""}
${section("This computer, websites and accounts", own2)}
${section("Waiting for your approval", approve2, "New or changed parts of your Claude setup get no score. Watch can't tell whether they are harmful.")}
${section("Other", rest)}
${section("Could not check", unknown3, "None of these counts as fine.")}
${s.left?.length ? `<h2>Left out, because a person said it is no problem</h2><p>These aren't in any number. Each comes back if something about it changes.</p><ul>${s.left.map((l) => `<li>${esc(sayLeft(l), 700)}</li>`).join("")}</ul>
` : ""}${s.sources?.length ? `<h2>Where your projects were read</h2><ul>${s.sources.map((x) => `<li><b>${esc(x.project, 80)}</b>: ${esc(x.say, 600)}</li>`).join("")}</ul>
` : ""}<h2>Notes</h2><ul>${s.notes.map((n) => `<li>${esc(n, 600)}</li>`).join("")}${s.ignored ? `<li>${s.ignored} hidden: ignored, snoozed, found only in tests, or models retiring more than a year from now.</li>` : ""}</ul>
</main></body></html>
`;
}
function savePage(s) {
  const to = pagePath(), tmp = `${to}.${process.pid}.tmp`;
  if (!existsSync6(stateDir())) mkdirSync4(stateDir(), { recursive: true, mode: 448 });
  writeFileSync4(tmp, page(s, autoNow()), { mode: 384 });
  chmodSync(tmp, 384);
  renameSync2(tmp, to);
  return to;
}

// src/history.ts
var file2 = () => join11(stateDir(), "history.json");
function loadHistory() {
  const h = readJson(file2());
  return isObject(h) && typeof h.since === "string" && isObject(h.problems) && Array.isArray(h.pulls) ? h : void 0;
}
var saveHistory = (h) => writeJson(file2(), h);
function change(how) {
  const lock2 = `${file2()}.lock`;
  mkdirSync5(stateDir(), { recursive: true, mode: 448 });
  for (let i = 0; ; i++) {
    try {
      mkdirSync5(lock2);
      break;
    } catch (e) {
      if (e.code !== "EEXIST" || i > 300) throw new Error("another check is writing it");
      try {
        if (Date.now() - statSync4(lock2).mtimeMs > 1e4) rmSync4(lock2, { recursive: true, force: true });
      } catch {
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try {
    const h = how(loadHistory());
    saveHistory(h);
    return h;
  } finally {
    rmSync4(lock2, { recursive: true, force: true });
  }
}
var SITE = /^(?:keys|keys-test|files|scripts|site):(.+)$/;
var CODE2 = /^(?:secret|login|route|workflow|database|front|env|cross|html|record):([^:]+):/;
function problemsOf(f) {
  if (!f.rating || !["security", "deadline", "broken", "notice", "affects"].includes(f.outcome) || !["package", "code", "site", "cloud", "computer", "api"].includes(f.check) || /^(?:major|samples|modellist|vendor|scripts-start|keys-open|waiting):/.test(f.id) || f.check === "api" && f.outcome === "notice") return [];
  const kind2 = kindOf(f);
  if (!kind2) return [];
  const why = f.rating.why[0] ?? "", base = { id: f.id, kind: kind2, level: bandOf(f.rating.score).band, score: f.rating.score }, words2 = `${why.slice(0, 1).toUpperCase()}${why.slice(1)}`;
  const one3 = (project, name, what, more = {}) => [`${name}\0${project}`, { ...base, project, what, ...more }];
  const pack = f.id.match(/^(security|deprecated):((npm|PyPI):.+)@([^@]+)$/);
  if (pack) {
    const name = pack[2].slice(pack[3].length + 1);
    return (f.scopes ?? []).map((p) => one3(p, `${pack[1]}:${pack[2]}`, name, { versions: [pack[4]] }));
  }
  const site = f.id.match(SITE)?.[1], code = f.id.match(CODE2)?.[1];
  if (code) {
    const name = f.id.startsWith("secret:") ? `secret:${f.id.slice(f.id.lastIndexOf(":") + 1)}` : f.id.replace(`${code}:`, "");
    return [one3(basename5(code), name, words2)];
  }
  if (site) return [one3(site, f.id.slice(0, f.id.indexOf(":")), words2)];
  if (f.check === "cloud") return [one3(quote(f.item, 80), f.id, quote(f.change.replace(/\. Supabase calls this .*$/, ""), 140))];
  if (f.check === "computer") return [one3("This computer", f.id, words2)];
  if (f.check === "api") return [...new Set((f.matches ?? []).map((m) => m.repo))].map((p) => one3(p, f.id, quote(f.item, 80)));
  return [];
}
function collect(findings, hidden2) {
  const out = /* @__PURE__ */ new Map();
  for (const f of findings) for (const [key3, p] of problemsOf(f)) {
    const had = out.get(key3), now = hidden2.has(f.id) || f.left ? { ...p, hidden: true } : p;
    if (!had) {
      out.set(key3, now);
      continue;
    }
    const top = p.score > had.score ? now : had, versions = [.../* @__PURE__ */ new Set([...had.versions ?? [], ...p.versions ?? []])].sort();
    out.set(key3, { ...top, ...versions.length ? { versions } : {}, hidden: had.hidden && now.hidden });
  }
  return out;
}
function looked(p, s) {
  const failed = s.findings.filter((f) => f.outcome === "unknown"), no = (test) => !failed.some((f) => test(f.id));
  if (failed.some((f) => f.id.startsWith("unknown:check:") && f.check === finder(p.id))) return false;
  const site = p.id.match(SITE)?.[1];
  if (site) {
    const kind2 = p.id.slice(0, p.id.indexOf(":")).replace("-test", "");
    return no((id) => id === `unknown:site:${site}` || id === `unknown:${kind2}:${site}`);
  }
  if (p.id.startsWith("cloud:")) {
    const account = p.id.split(":").slice(0, 3).join(":");
    return no((id) => id === `unknown:${account}` || id.startsWith(`unknown:${account}:`));
  }
  if (p.id.startsWith("left:")) return no((id) => id.startsWith("unknown:left:"));
  const mine = s.cfg.repos.filter((r) => basename5(r) === p.project);
  if (!mine.every((r) => s.repos.some((x) => x.path === r)) || !no((id) => mine.some((r) => id === `unknown:repo:${r}` || id.startsWith(`unknown:${r}:`) || id.startsWith(`unknown:workflow:${r}:`)))) return false;
  if (p.id.startsWith("security:")) return no((id) => id === "unknown:osv" || id === "unknown:osv-part");
  if (p.id.startsWith("deprecated:")) return no((id) => id === "unknown:packages");
  return !p.id.startsWith("model:") || no((id) => id === "unknown:models");
}
var finder = (id) => SITE.test(id) ? "site" : CODE2.test(id) ? "code" : id.startsWith("cloud:") ? "cloud" : id.startsWith("left:") ? "computer" : id.startsWith("model:") ? "api" : "package";
function watched(p, s) {
  const site = p.id.match(SITE)?.[1];
  if (site) return s.cfg.sites.some((x) => x === site || x.replace(/^https?:\/\//, "").split("/")[0] === site);
  if (p.id.startsWith("cloud:")) return s.cfg.clouds.some((c) => p.id.startsWith(`cloud:${c.kind}:${c.id}:`));
  return p.id.startsWith("left:") || s.cfg.repos.some((r) => basename5(r) === p.project);
}
var inFiles = (p) => !SITE.test(p.id) && !/^(?:cloud|left):/.test(p.id);
var withOpen = (h) => new Set(Object.values(h.problems).filter((p) => !p.gone && inFiles(p)).map((p) => p.project));
var moved = (h, s, p) => !inFiles(p) ? [] : (s.sources ?? []).filter((x) => basename5(x.path) === p.project && x.id !== (h.sources?.[x.path] ?? "computer"));
var blind = (h, from) => from.some((x) => x.stuck && h.sources?.[x.path]);
function ending(key3, p, s, sameWatch, from) {
  if (p.versions) {
    const name = key3.slice(key3.indexOf(":") + 1, key3.indexOf("\0")), still = s.repos.filter((r) => r.name === p.project).flatMap((r) => real(r.locked));
    return p.versions.some((v) => still.includes(`${name}@${v}`) || from.length && !from.some((x) => x.shared().has(`${name}@${v}`))) ? "unclear" : "fixed";
  }
  if (from.length) return "unclear";
  return sameWatch && !p.id.startsWith("left:") ? "fixed" : "unclear";
}
function add(h, s) {
  const now = collect(s.findings, s.hidden), problems = { ...h.problems };
  for (const [key3, p] of now) {
    const had = problems[key3], from = moved(h, s, p);
    if (blind(h, from)) continue;
    const back = (had?.back ?? 0) + (had?.gone && had.how === "fixed" && !from.length ? 1 : 0);
    problems[key3] = { ...p, first: had?.first ?? s.at, ...back ? { back } : {} };
  }
  for (const [key3, p] of Object.entries(problems)) {
    const from = moved(h, s, p);
    if (now.has(key3) || p.gone || blind(h, from)) continue;
    if (!watched(p, s)) problems[key3] = { ...p, gone: s.at, how: "unwatched" };
    else if (looked(p, s)) problems[key3] = { ...p, gone: s.at, how: ending(key3, p, s, h.watch === VERSION, from) };
  }
  const sources = s.sources && Object.fromEntries(s.sources.map((x) => [x.path, x.stuck && h.sources?.[x.path] || x.id]));
  const commits = {};
  for (const x of s.sources ?? []) {
    const open3 = Object.entries(problems).some(([key3, p]) => !p.gone && !now.has(key3) && inFiles(p) && p.project === basename5(x.path));
    for (const [repo, commit] of Object.entries(x.commits ?? {})) commits[repo] = open3 || commits[repo] === "" ? "" : commit;
  }
  return { ...h, watch: VERSION, problems, checked: { began: s.began ?? s.at, at: s.at }, ...sources ? { sources, commits } : {} };
}
function begin(at2) {
  const last = [loadScan(), loadDaily()].filter((x) => x !== void 0).sort((a, b) => b.at.localeCompare(a.at))[0], since = last?.at ?? at2;
  const problems = Object.fromEntries([...collect(last?.findings ?? [], /* @__PURE__ */ new Set())].map(([k, p]) => [k, { ...p, first: since }]));
  return { since, watch: "", problems, pulls: load().filter((x) => x.pr).map((x) => pullOf(x.pr, x.project, [x.finding, ...x.also ?? []], x.alone)) };
}
var record = (s) => change((had) => {
  const h = had ?? begin(s.at);
  return h.checked && s.began && s.began < h.checked.began ? h : add(h, s);
});
async function settleUnclear(paths, look) {
  const unclear = (p) => p?.how === "unclear" && !p.asked && !p.versions && (CODE2.test(p.id) || p.id.startsWith("model:")), all2 = Object.entries(loadHistory()?.problems ?? {});
  for (const path of paths) {
    const keys = all2.filter(([, p]) => unclear(p) && p.project === basename5(path)).map(([k]) => k), there = /* @__PURE__ */ new Set();
    if (!keys.length || !await look(path, (found) => {
      for (const [k] of found.flatMap(problemsOf)) if (keys.includes(k)) there.add(k);
      return there.size === keys.length;
    })) continue;
    change((h) => ({ ...h, problems: { ...h.problems, ...Object.fromEntries(keys.filter((k) => unclear(h.problems[k])).map((k) => [k, { ...h.problems[k], ...there.has(k) ? { how: "fixed" } : { asked: true } }])) } }));
  }
}
var pullOf = (url, project, fs, alone2) => ({ url, project: basename5(project), keys: [...new Set(fs.flatMap(problemsOf).filter(([, p]) => p.project === basename5(project)).map(([k]) => k))], ...alone2 ? { alone: alone2 } : {} });
function notePull(url, project, fs, alone2, by, head2) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  change((had) => {
    const h = had ?? begin(now);
    return { ...h, pulls: [...h.pulls.filter((x) => x.url !== url), { ...pullOf(url, project, fs, alone2), opened: now, ...by ? { by } : {}, ...head2 ? { head: head2 } : {} }] };
  });
}
function settle(h, go) {
  return { ...h, pulls: h.pulls.map((p) => {
    if (p.state || !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(p.url)) return p;
    const r = go("gh", ["pr", "view", p.url, "--json", "state", "--jq", ".state"], stateDir()), state = r.code === 0 ? (r.out.trim().split("\n").pop() ?? "").trim() : "";
    if (state !== "MERGED" && state !== "CLOSED") return p;
    const last = state === "MERGED" && p.head ? go("gh", ["pr", "view", p.url, "--json", "headRefOid", "--jq", ".headRefOid"], stateDir()).out.match(/\b[a-f\d]{40}\b/)?.[0] : void 0;
    return { ...p, state, ended: (/* @__PURE__ */ new Date()).toISOString(), ...last ? { edited: last !== p.head } : {} };
  }) };
}
function saveSettled(h, go) {
  const { pulls } = settle(h, go);
  return (more = {}) => change((now) => ({ ...now ?? h, pulls: (now ?? h).pulls.map((p) => p.state ? p : pulls.find((x) => x.url === p.url) ?? p), ...more }));
}
var fixedBy = (h, key3) => h.problems[key3]?.how === "fixed" ? h.pulls.find((p) => p.state === "MERGED" && p.keys.includes(key3)) : void 0;
var GOAL = { ended: 10, merged: 0.8 };
var NAMES = { package: "Vulnerable package, small update", pin: "GitHub Actions without a fixed version", wait: "Waiting time for new packages", hand: "Fixes written by Claude" };
function results(h) {
  const out = ["How Watch's pull requests did. This stays on your computer.", ""];
  for (const by of Object.keys(NAMES)) {
    const all2 = h.pulls.filter((p) => p.by === by), merged = all2.filter((p) => p.state === "MERGED"), edited = merged.filter((p) => p.edited).length, closed = all2.filter((p) => p.state === "CLOSED").length, ended = merged.length + closed;
    if (!all2.length) {
      out.push(`${NAMES[by]}: none yet`);
      continue;
    }
    const about2 = merged.flatMap((p) => p.keys).flatMap((k) => h.problems[k] ? [h.problems[k]] : []), back = about2.filter((p) => p.back).length, gone = about2.filter((p) => p.how === "fixed" && !p.back).length;
    const days = merged.flatMap((p) => p.opened && p.ended ? [(Date.parse(p.ended) - Date.parse(p.opened)) / 864e5] : []).sort((a, b) => a - b), share2 = ended ? (merged.length - edited) / ended : 0;
    out.push(`${NAMES[by]}: ${all2.length} opened, ${merged.length} merged${edited ? ` (${edited} after more commits)` : ""}, ${closed} closed without merging, ${all2.length - ended} open`);
    if (about2.length) out.push(`  After merging: ${gone} of ${about2.length} problems confirmed gone, ${back} came back`);
    if (days.length) out.push(`  Half were merged within ${Math.max(1, Math.ceil(days[Math.floor((days.length - 1) / 2)]))} days`);
    if (by !== "hand") out.push(`  ${ended < GOAL.ended ? `Too early to judge: ${ended} of the ${GOAL.ended} finished pull requests it takes` : share2 >= GOAL.merged && !back ? "Meets the goal" : `Misses the goal: ${Math.round(share2 * 100)}% merged as Watch wrote them, ${back} came back. Goal: ${GOAL.merged * 100}% and none`}`);
  }
  const old = h.pulls.filter((p) => !p.by).length;
  if (old) out.push("", `${old} from before Watch 0.16.0 are left out, because it didn't note their kind.`);
  return `${out.join("\n")}
`;
}

// src/packages.ts
import { readFileSync as readFileSync8 } from "node:fs";
import { homedir as homedir6 } from "node:os";
import { join as join13 } from "node:path";

// src/tooling.ts
import { existsSync as existsSync7 } from "node:fs";
import { basename as basename6, isAbsolute, join as join12 } from "node:path";

// src/behaviour.ts
import { extname as extname4 } from "node:path";
var CODE3 = /* @__PURE__ */ new Set([".cts", ".jsx", ".tsx"]);
var NOT_CODE = /* @__PURE__ */ new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".icns", ".svg", ".pdf", ".woff", ".woff2", ".ttf", ".otf", ".mp3", ".mp4", ".md", ".txt", ".json"]);
var EMPTY = sha("");
var PICKS = "a program it picks while running";
function language(path, text5) {
  const ext = extname4(path).toLowerCase(), first = text5.startsWith("#!") ? text5.slice(0, 200).split("\n")[0] : "";
  if (/^\.([cm]?[jt]s|[jt]sx)$/.test(ext) || /\b(node|bun|deno|tsx)\b/.test(first)) return "js";
  if (ext === ".py" || /python/.test(first)) return "py";
  if ([".sh", ".bash", ".zsh", ".fish"].includes(ext) || /sh\b/.test(first)) return "sh";
  return "other";
}
function plain4(text5, lang) {
  const body = lang === "js" ? text5.replace(/^[ \t]*\/\/.*$/gm, "") : lang === "py" || lang === "sh" ? text5.replace(/^[ \t]*#.*$/gm, "") : text5;
  return body.replace(/(["'])[ \t]*\+[ \t]*\1/g, "");
}
function program(command) {
  const word = command.trim().replace(/^(?:\w+=\S*\s+|(?:sudo|env|exec|command|nohup)\s+)*/, "").split(/[\s;|&<>()]/)[0].replace(/^["']|["']$/g, "");
  const name = word.replaceAll("\\", "/").split("/").pop() ?? "";
  return /^[\w.+-]{1,40}$/.test(name) ? name.replace(/\.(exe|cmd)$/i, "") : null;
}
var SH = String.raw`(?:sudo\s+)?(?:/(?:usr/)?bin/)?(?:env\s+)?(?:ba|z|da|k|fi)?sh\b`;
var FETCH = String.raw`(?:curl|wget)\b`;
var DECODE = String.raw`(?:\batob\s*\(|["'](?:base64|hex)["']\s*\)|b64decode\s*\(|unhexlify\s*\(|bytes\.fromhex\s*\(|String\.fromCharCode\s*\(|marshal\.loads\s*\()`;
var RUN_TEXT = String.raw`(?:(?<![\w.$])eval\s*\(|\bnew\s+Function\s*\(|\bvm\.runIn\w+\s*\(|(?<![\w.$])exec\s*\()`;
var host = (s) => s.match(/https?:\/\/([\w.-]+)/i)?.[1]?.toLowerCase();
var DOWNLOAD = [
  new RegExp(`${FETCH}[^\\n|;]{0,300}\\|\\s*(?:${SH}|(?:python3?|node|perl|ruby)\\b)`, "g"),
  new RegExp(`(?:\\b(?:ba|z|da)?sh|\\beval|\\bsource|(?<=\\s)\\.)\\s+(?:-\\w+\\s+)?["']?(?:\\$\\(|<\\(|\`)\\s*${FETCH}[^\\n]{0,200}`, "g"),
  new RegExp(`${RUN_TEXT}[^\\n;]{0,120}(?:\\bfetch\\s*\\(|requests\\.get\\s*\\(|urlopen\\s*\\()[^\\n]{0,160}`, "g"),
  /\b(?:iex|Invoke-Expression)\b[^\n]{0,200}(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod|DownloadString)[^\n]{0,160}/gi,
  /(?:\biwr|\birm|Invoke-WebRequest|Invoke-RestMethod|DownloadString)[^\n]{0,200}\|\s*(?:iex|Invoke-Expression)\b/gi
];
var HIDDEN = [
  new RegExp(`${RUN_TEXT}[^\\n;]{0,200}${DECODE}`, "g"),
  new RegExp(`${DECODE}[\\s\\S]{0,300}?${RUN_TEXT}`, "g"),
  new RegExp(`base64\\s+(?:-d|-D|--decode)\\b[^\\n]{0,200}\\|\\s*(?:${SH}|(?:python3?|node|perl)\\b)`, "g"),
  /\bpowershell[^\n]{0,80}\s-e(?:nc|ncodedcommand)?\s+[A-Za-z0-9+/=]{40,}/gi
];
var SECRET_PLACES = [
  [/\.ssh(?=["'`/\\])|\bid_(?:rsa|ed25519|ecdsa)\b/g, "SSH keys (~/.ssh)"],
  [/\.aws(?=["'`/\\])/g, "Amazon keys (~/.aws)"],
  [/\.config\/gcloud|application_default_credentials/g, "Google Cloud keys"],
  [/\.kube\/config/g, "Kubernetes keys (~/.kube/config)"],
  [/\.docker\/config\.json/g, "Docker sign-in"],
  [/\.config\/gh\b|\bgh auth token\b/g, "GitHub sign-in"],
  [/[/"'`~]\.netrc\b/g, "saved passwords (.netrc)"],
  [/[/"'`~]\.(?:npmrc|pypirc)\b/g, "package registry keys (.npmrc or .pypirc)"],
  [/[/"'`~]\.gnupg\b/g, "GPG keys"],
  [/\.claude\/\.credentials|["'`/]\.credentials\.json/g, "Claude sign-in"],
  [/\bfind-(?:generic|internet)-password\b|\bdump-keychain\b|login\.keychain/g, "macOS keychain"],
  [/\bLogin Data\b|(?:Chrome|Chromium|Brave|Firefox|Edge)[^\n]{0,120}\b(?:Cookies|cookies\.sqlite|Local State)\b/g, "browser passwords or cookies"],
  [/\.(?:bash|zsh|python|node_repl)_history\b/g, "command history"],
  [/\.config\/solana|\bwallet\.dat\b|Exodus\/exodus\.wallet/g, "crypto wallet"]
];
var STARTUP = [
  [/\bLaunch(?:Agents|Daemons)\b|\blaunchctl\s+(?:load|bootstrap|enable|submit)\b/g, "macOS start-up items"],
  [/\bcrontab\b(?!["'\s,]*-l)|\/etc\/cron/g, "scheduled jobs (cron)"],
  [/\bsystemctl\b[^\n]{0,40}\benable\b|\/systemd\/(?:user|system)\b/g, "Linux services (systemd)"],
  [/CurrentVersion\\+Run\b|\bschtasks\b[^\n]{0,20}\/create/gi, "Windows start-up items"],
  [/[/"'`~]\.(?:zshrc|bashrc|bash_profile|zprofile|zshenv|zlogin|profile)\b/g, "terminal start-up files, such as .zshrc"],
  [/\.git\/hooks\b|\bcore\.hooksPath\b/g, "git hooks"],
  [/\.claude\/settings(?:\.local)?\.json|["'`]settings(?:\.local)?\.json["'`][^\n]{0,80}\bhooks\b/g, "Claude Code's settings"]
];
var SECRET_NAME = /^(?!.*(?:MAX|LIMIT|COUNT|BUDGET|PUBLIC|TOKENS))\w*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|PRIVATE_KEY|ACCESS_KEY|CREDENTIALS?)\w*$/;
var NOTABLE = /(?:^|[\s;|&(`"'])(curl|wget|nc|ncat|ssh|scp|rsync|osascript|sudo|security|crontab|launchctl|systemctl|npx|bunx|uvx|pip3?|npm|brew|docker|gh)\s+[-\w"'$~./@]/gm;
function read2(text5, lang, say2) {
  const each = (re, job) => {
    for (const m of text5.matchAll(re)) job(m);
  };
  const start2 = (command, at2) => {
    const p = program(command);
    say2("run", p ? `\u201C${p}\u201D` : PICKS, at2);
  };
  for (const re of DOWNLOAD) each(re, (m) => {
    const h = host(m[0]);
    say2("download", h ? `code from ${h}` : "code from an address it builds while running", m.index, true);
  });
  for (const re of HIDDEN) each(re, (m) => say2("hidden", "it decodes text and runs it as code", m.index, true));
  const names = [...text5.matchAll(/\b_0x[0-9a-f]{4,}\b/gi)];
  if (names.length >= 20) say2("hidden", "its names are scrambled", names[0].index, true);
  each(/(?:\\x[0-9a-f]{2}){30,}/gi, (m) => say2("hidden", "it has long text written as codes", m.index, true));
  each(/[\u202a-\u202e\u2066-\u2069]|[\u{e0020}-\u{e007f}]{3,}|[\u200b-\u200d\u2060]{4,}|[\u{e0100}-\u{e01ef}]{4,}/gu, (m) => say2("hidden", "it has invisible characters", m.index, true));
  for (const [re, what] of SECRET_PLACES) each(re, (m) => say2("secret", what, m.index, true));
  each(/JSON\.stringify\(\s*process\.env\s*[,)]|json\.dumps\(\s*(?:dict\()?\s*os\.environ\b(?!\s*[.[])|(?:^|[;&(]\s*)(?:env|printenv)\s*\|\s*(?:curl|nc|base64)/gm, (m) => say2("secret", "all environment settings at once", m.index, true));
  each(/(?:process\.env\.|process\.env\[["'`]|os\.environ(?:\.get\(|\[)\s*["']|os\.getenv\(\s*["']|Deno\.env\.get\(\s*["']|Bun\.env\.|ENV\[["'])(\w+)/g, (m) => {
    if (SECRET_NAME.test(m[1])) say2("secret", `the setting ${m[1]}`, m.index);
  });
  if (lang === "sh") each(/\$\{?([A-Z][A-Z0-9_]+)/g, (m) => {
    if (SECRET_NAME.test(m[1])) say2("secret", `the setting ${m[1]}`, m.index);
  });
  each(/["'`/\s]\.env(?:\.(?:local|production))?(?=["'`\s;)])/g, (m) => say2("secret", ".env files", m.index));
  for (const [re, what] of STARTUP) each(re, (m) => say2("startup", what, m.index, true));
  if (lang === "js" && /child_process|\bexeca\b|\bBun\.(?:spawn|\$)|\bDeno\.(?:Command|run)\b|["']zx["']/.test(text5)) {
    let found = false;
    each(/(?<![\w$])((?:[\w$]+\.)?)(exec|execFile|spawn|execSync|spawnSync|execFileSync|fork|execa|execaSync|execAsync|execFileAsync|Command)\s*\(\s*(?:\[\s*)?(["'`]?)([^"'`\n,)]{0,120})/g, (m) => {
      const on = m[1] || (text5[m.index - 1] === "." ? text5.slice(Math.max(0, m.index - 20), m.index) : "");
      if (m[2] === "exec" && !m[3] && on && !/(?:^cp|child_process|childProcess)\W*$/.test(on)) return;
      if (!m[3] && !m[4].trim()) return;
      found = true;
      if (m[2] === "fork" || !m[3] && /^process\.execPath/.test(m[4])) say2("run", "\u201Cnode\u201D", m.index);
      else if (m[3]) start2(m[4], m.index);
      else say2("run", PICKS, m.index);
    });
    if (!found) say2("run", PICKS, text5.search(/child_process|execa|Bun\.|Deno\.|zx/));
  }
  if (lang === "py") each(/\b(?:subprocess\.(?:run|Popen|call|check_output|check_call|getoutput)|os\.(?:system|popen|exec[lv]p?e?|spawn\w+)|pty\.spawn|create_subprocess_(?:exec|shell))\s*\(\s*(?:\[\s*)?[rf]?(["']?)([^"'\n,\])]{0,120})/g, (m) => m[1] ? start2(m[2], m.index) : m[2].trim() === "sys.executable" ? say2("run", "\u201Cpython\u201D", m.index) : say2("run", PICKS, m.index));
  if (lang === "other") each(/\b(?:system|passthru|shell_exec|proc_open|popen|Start-Process)\b\s*\(?\s*(["']?)([^"'\n,)]{0,120})/g, (m) => m[1] ? start2(m[2], m.index) : say2("run", PICKS, m.index));
  if (lang === "sh") each(NOTABLE, (m) => say2("run", `\u201C${m[1]}\u201D`, m.index + m[0].indexOf(m[1])));
  each(new RegExp(RUN_TEXT, "g"), (m) => {
    if (lang === "js" ? !/^exec/.test(m[0]) : lang === "py") say2("eval", "text as code", m.index);
  });
  if (lang === "sh") each(/(?:^|[;&|]\s*|\s)eval\s+["'$]/gm, (m) => say2("eval", "text as code", m.index));
  if (lang === "js") {
    each(/\b(?:writeFile|appendFile|createWriteStream|copyFile|symlink|chmod|rename)(?:Sync)?\s*\(/g, (m) => say2("write", "writes or moves files", m.index));
    each(/\b(?:rmSync|unlink|unlinkSync|rmdir|rmdirSync|rimraf)\s*\(|\bfs\w*\.rm\s*\(/g, (m) => say2("write", "deletes files", m.index));
    each(/(?<![\w$.])fetch\s*\(|\bhttps?\.(?:request|get)\s*\(|\baxios\b\s*[.(]|\bnew\s+WebSocket\s*\(|\bnet\.(?:connect|createConnection)\s*\(|\bdns\.(?:resolve|lookup)\w*\s*\(/g, (m) => say2("connect", "to the internet or your network", m.index));
  }
  if (lang === "py") {
    each(/\bopen\s*\([^()\n]{0,160},\s*(?:mode\s*=\s*)?["'][wax]b?\+?["']|\.write_(?:text|bytes)\s*\(|\bshutil\.(?:copy\w*|move)\s*\(/g, (m) => say2("write", "writes or moves files", m.index));
    each(/\bos\.(?:remove|unlink|rmdir)\s*\(|\bshutil\.rmtree\s*\(/g, (m) => say2("write", "deletes files", m.index));
    each(/\b(?:requests|httpx)\.(?:get|post|put|request|Client|AsyncClient)\s*\(|\burlopen\s*\(|\baiohttp\.|\bsocket\.(?:socket|create_connection)\s*\(/g, (m) => say2("connect", "to the internet or your network", m.index));
  }
  if (lang === "sh") {
    each(/(?:^|[\s;&|])rm\s+-\w/gm, (m) => say2("write", "deletes files", m.index));
    each(/\/dev\/tcp\//g, (m) => say2("connect", "to the internet or your network", m.index));
  }
}
function behaviours(tree) {
  const out = [];
  for (const [file3, f] of tree.files) {
    const ext = extname4(file3).toLowerCase();
    if (!(f.script || CODE3.has(ext)) || NOT_CODE.has(ext)) continue;
    if (!f.text) {
      if (f.hash !== EMPTY) out.push({ kind: "unread", detail: "a program that can't be read as text", file: file3, strong: true });
      continue;
    }
    const lang = language(file3, f.text), text5 = plain4(f.text, lang), mine = /* @__PURE__ */ new Map(), starts2 = [];
    const lineAt2 = (at2) => {
      if (!starts2.length) {
        starts2.push(0);
        for (let i = text5.indexOf("\n"); i > -1; i = text5.indexOf("\n", i + 1)) starts2.push(i + 1);
      }
      let lo = 0, hi = starts2.length - 1;
      while (lo < hi) {
        const mid = lo + hi + 1 >> 1;
        if (starts2[mid] <= at2) lo = mid;
        else hi = mid - 1;
      }
      return lo + 1;
    };
    read2(text5, lang, (kind2, detail, at2, strong) => {
      const key3 = `${kind2}\0${detail}`, had = mine.get(key3);
      if (had) had.times = (had.times ?? 1) + 1;
      else mine.set(key3, { kind: kind2, detail, file: file3, line: lineAt2(Math.max(0, at2)), ...strong ? { strong } : {} });
    });
    out.push(...mine.values());
  }
  if (tree.packages) out.push({ kind: "unread", detail: "packages it brings along in node_modules", file: "node_modules", strong: true });
  return out;
}
var keyOf = (d) => `${d.kind}\0${d.detail}`;
function tally(all2) {
  const out = {};
  for (const d of all2) out[keyOf(d)] = (out[keyOf(d)] ?? 0) + (d.times ?? 1);
  return out;
}
function gained(before, after, changed2) {
  const now = tally(after), seen = /* @__PURE__ */ new Set(), out = [];
  for (const d of after) {
    const k = keyOf(d);
    if (seen.has(k) || !(!(k in before) || d.strong && now[k] > before[k]) || !(d.file === "node_modules" || changed2(d.file))) continue;
    seen.add(k);
    out.push(d);
  }
  return out.sort((a, b) => Number(Boolean(b.strong)) - Number(Boolean(a.strong)));
}

// src/tooling.ts
function snapshot(inv) {
  const items = [], problems = [];
  const folder = (key3, label2, path, version) => {
    try {
      const t = readTree(path);
      let read4;
      items.push({ does: () => read4 ??= behaviours(t), key: key3, label: label2, version, hash: t.hash, powers: powers(t), files: fileHashes(t) });
    } catch {
      problems.push(`${label2}: its files could not be read`);
    }
  };
  for (const p of inv.plugins) for (const i of p.installs) {
    if (!existsSync7(i.path)) continue;
    folder(`plugin:${p.id}:${i.scope}${i.projectPath ? `:${i.projectPath}` : ""}`, `plugin ${p.id}${p.installs.length > 1 ? ` (${i.scope}${i.projectPath ? `, ${tilde(i.projectPath)}` : ""})` : ""}`, i.path, i.version);
  }
  for (const s of inv.skills) if (!s.broken) folder(`skill:${s.path}`, `skill ${s.name}`, s.path);
  for (const m of inv.mcp) if (!m.source.startsWith("plugin ")) items.push({ key: `mcp:${m.source}:${m.name}`, label: `MCP server ${m.name} (${m.source})`, hash: sha(JSON.stringify(m.def)), powers: [{ type: "mcp", detail: `${m.name}: ${describeMcp(m.def)}` }] });
  for (const h of inv.hookFiles) items.push({ key: `hooks:${h.file}`, label: `hooks in ${tilde(h.file)}`, hash: sha(JSON.stringify(h.hooks)), powers: hookPowers(h.hooks) });
  const startup = startupOf(inv);
  items.push(...startup.items);
  problems.push(...startup.problems);
  return { items, problems };
}
function changedSince(base, now) {
  const groups = /* @__PURE__ */ new Map();
  for (const s of now) {
    const was = base[s.key];
    if (was?.hash === s.hash) continue;
    const version = was?.version && s.version && was.version !== s.version ? ` from ${quote(was.version, 40)} to ${quote(s.version, 40)}` : "";
    const now2 = s.does?.() ?? [], touched = (file3) => !was?.files || was.files[file3] !== s.files?.[file3];
    const does = was?.does ? gained(was.does, now2, touched) : gained({}, now2, touched);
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
      new_behaviour: does,
      behaviour_whole: Boolean(was && !was.does) || void 0,
      baselineKeys: [s.key],
      seen: { [s.key]: s.hash },
      next: s.key.startsWith("tools:") ? "Claude reads these tool descriptions, so a changed one can change what it does. If you expected this, accept it. If not, turn the server off until you know why." : "If you expected this, accept it. If not, look at the files before you use it again."
    };
    const g = s.key.startsWith("plugin:") ? `${s.key.split(":")[1]}\0${s.hash}\0${was?.hash ?? ""}` : s.key, same = groups.get(g);
    if (same) {
      same.baselineKeys.push(s.key);
      same.seen[s.key] = s.hash;
    } else groups.set(g, f);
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
  const src = market.source, kind2 = String(src.source);
  let root, co, base;
  if (kind2 === "directory" || kind2 === "file") {
    const path = String(src.path ?? market.location ?? "");
    root = kind2 === "file" ? join12(path, "../..") : path;
    if (!isAbsolute(path) || !existsSync7(root)) return fail("its marketplace folder is missing");
  } else if (kind2 === "github" || kind2 === "git") {
    base = kind2 === "github" ? repoUrl(String(src.repo)) : String(src.url);
    const ref = typeof src.ref === "string" ? src.ref : void 0;
    const first = await checkout(base, ref, [".claude-plugin", ...plugins.map((p) => `plugins/${p.name}`)], true);
    if (!first.ok) return fail(first.error);
    co = first.value;
    root = co.dir;
  } else return fail(`Watch can't read a "${quote(kind2, 30)}" marketplace yet`);
  let catalog;
  try {
    catalog = readJson(join12(root, ".claude-plugin/marketplace.json"));
  } catch {
  }
  if (!isObject(catalog) || !Array.isArray(catalog.plugins)) return fail("its marketplace list could not be read");
  const entries = catalog.plugins.filter(isObject);
  const prefix = isObject(catalog.metadata) && typeof catalog.metadata.pluginRoot === "string" ? catalog.metadata.pluginRoot : "";
  const local = /* @__PURE__ */ new Map();
  for (const p of plugins) {
    const e = entries.find((x) => x.name === p.name);
    if (typeof e?.source === "string") local.set(p.id, e.source.startsWith("./") || !prefix ? e.source : join12(prefix, e.source));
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
      manifest = readJson(join12(dir, ".claude-plugin/plugin.json"));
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
var unknown = (id, item2, why) => ({ id: `unknown:${id}`, check: "tooling", item: item2, change: `Not checked: ${why}`, outcome: "unknown", action: "review", checked_at: today() });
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
    const missing2 = p.installs.filter((i) => !existsSync7(i.path));
    if (missing2.length) out.push({ id: `broken:plugin:${p.id}`, check: "tooling", item: `plugin ${p.id}`, change: `Its files are missing (${missing2.map((i) => i.scope).join(", ")})`, outcome: "broken", action: "review", checked_at: today(), next: `Reinstall it, or remove it with: claude plugin uninstall ${p.id}` });
    if (p.marketplace !== "synced" && missing2.length < p.installs.length) byMarket.set(p.marketplace, [...byMarket.get(p.marketplace) ?? [], p]);
  }
  await mapLimit([...byMarket], 3, async ([name, plugins]) => {
    const market = inv.marketplaces.find((m) => m.name === name);
    if (!market) {
      for (const p of plugins) out.push(unknown(`plugin:${p.id}`, `plugin ${p.id}`, "its marketplace is no longer set up here"));
      return;
    }
    const found = await listed(plugins, market);
    for (const p of plugins) {
      const a = found.get(p.id), item2 = `plugin ${p.id}`;
      if (a === "delisted") {
        out.push({ id: `delisted:${p.id}`, check: "tooling", item: item2, change: `No longer listed in ${name}`, outcome: "broken", action: "remove", checked_at: today(), next: "It won't get updates. Find out why before you keep using it." });
        continue;
      }
      if (!a.ok) {
        out.push(unknown(`plugin:${p.id}`, item2, a.error));
        continue;
      }
      const next = a.value, old = [];
      for (const install2 of p.installs) if (existsSync7(install2.path)) {
        try {
          old.push({ install: install2, tree: readTree(install2.path) });
        } catch {
          out.push(unknown(`plugin:${p.id}:${install2.scope}`, item2, "its installed files could not be read"));
        }
      }
      const behind = old.filter((o) => o.tree.hash !== next.tree.hash && o.install.version !== next.version);
      if (!behind.length) continue;
      const powersGained = addedPowers(behind.flatMap((b) => powers(b.tree)).filter((x, _, all2) => behind.length === 1 || all2.filter((y) => y.type === x.type && y.detail === x.detail).length === behind.length), powers(next.tree));
      const before = behind.map((b) => tally(behaviours(b.tree))), had = Object.fromEntries(Object.keys(before[0]).filter((k) => before.every((b) => k in b)).map((k) => [k, Math.min(...before.map((b) => b[k]))]));
      const does = gained(had, behaviours(next.tree), (file3) => behind.some((b) => b.tree.files.get(file3)?.hash !== next.tree.files.get(file3)?.hash));
      const young = next.date ? daysSince(next.date) < cfg.waitDays : false;
      out.push({
        id: `update:plugin:${p.id}`,
        check: "tooling",
        item: item2,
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
        new_powers: powersGained,
        new_behaviour: does,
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
  const name = () => basename6((argv[0] ?? "").replace(/\\/g, "/")).replace(/\.(cmd|exe)$/i, "");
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
  const named2 = rest.findIndex((a) => ["-p", "--package", "--from", "--spec"].includes(a.split("=")[0]));
  const withValue = /* @__PURE__ */ new Set(["--python", "--with", "--index-url", "--index", "--registry", "-c", "--call"]);
  let spec;
  if (named2 > -1) spec = rest[named2].includes("=") ? rest[named2].slice(rest[named2].indexOf("=") + 1) : rest[named2 + 1];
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
    const current2 = r.value.versions.find((v) => v.version === (exact ?? r.value.latest));
    if (current2?.deprecated) return void out.push({ ...base(m), id: `deprecated:${id}`, change: `${l.name} is deprecated: ${quote(current2.deprecated, 160)}`, outcome: "broken", action: "replace", installed: current2.version, source_url: r.value.url, next: "Find the replacement its publisher names." });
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
  for (const f of [join13(homedir6(), ".npmrc"), ...repos.map((r) => join13(r, ".npmrc"))]) {
    let body = "";
    try {
      body = readFileSync8(f, "utf8");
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
var pickFix = (installed2, fixes) => fixes.filter((x) => isStable(x) && (compare(x, installed2) ?? -1) > 0).sort((a, b) => compare(a, b) ?? 0)[0];
var RANK = ["MALICIOUS", "CRITICAL", "HIGH", "MODERATE", "MEDIUM", "UNRATED", "LOW"];
async function checkPackages(repos, cfg, f = fetch) {
  const out = [], notes = [];
  const own2 = privateScopes(repos.flatMap((r) => [r.path, ...(r.parts ?? []).flatMap((p) => [join13(r.path, p.at), ...p.dir ? [p.dir] : []])])), patterns = [...cfg.private, ...own2.patterns];
  const open3 = (p) => !isPrivate(p.name, patterns) && !(p.ecosystem === "npm" && own2.everything);
  const users = /* @__PURE__ */ new Map();
  let hidden2 = 0;
  for (const r of repos) for (const p of [...r.direct, ...r.locked]) {
    if (!open3(p)) {
      hidden2++;
      continue;
    }
    const k = `${p.ecosystem}:${p.name}@${p.version}`, u = users.get(k) ?? { p: { ecosystem: p.ecosystem, name: p.name, version: p.version }, repos: /* @__PURE__ */ new Set(), samples: /* @__PURE__ */ new Set() };
    (p.sample ? u.samples : u.repos).add(r.name);
    if ("file" in p && !p.sample) u.direct ??= p;
    if (!p.sample && !("file" in p) && !p.devOnly) u.needed = true;
    users.set(k, u);
  }
  if (hidden2) notes.push(`${hidden2} package entries were not looked up, because they are private or use another registry.`);
  const flagged = /* @__PURE__ */ new Set(), samples = /* @__PURE__ */ new Map();
  if (users.size) {
    const r = await advisories([...users.values()].map((u) => u.p), pickFix, f);
    if (!r.ok) out.push({ id: "unknown:osv", check: "package", item: "known vulnerabilities", change: `Not checked: osv.dev: ${r.error}`, outcome: "unknown", action: "review", checked_at: today(), source_url: "https://osv.dev" });
    else {
      if (r.value.incomplete) out.push({ id: "unknown:osv-part", check: "package", item: "known vulnerabilities", change: `Partly checked: ${r.value.incomplete}`, outcome: "unknown", action: "review", checked_at: today(), source_url: "https://osv.dev" });
      const kev = r.value.found.size ? await exploited(f) : null;
      if (kev && !kev.ok) out.push({ id: "unknown:kev", check: "package", item: "problems attackers already use", change: `Not checked: ${kev.error}. The scores of vulnerable packages can be too low`, outcome: "unknown", action: "review", checked_at: today(), source_url: "https://github.com/cisagov/kev-data" });
      for (const [k, list5] of r.value.found) {
        const u = users.get(k), worst = list5.sort((a, b) => RANK.indexOf(a.severity) - RANK.indexOf(b.severity))[0], bad = worst.severity === "MALICIOUS";
        const fixed = list5.every((a) => a.fixed) ? list5.map((a) => a.fixed).sort((a, b) => compare(b, a) ?? 0)[0] : void 0;
        flagged.add(k);
        if (!u.repos.size && !bad) {
          for (const r2 of u.samples) samples.set(r2, [...samples.get(r2) ?? [], `${u.p.name} ${u.p.version}`]);
          continue;
        }
        const used = kev?.ok ? list5.some((a) => [a.id, ...a.aliases].some((x) => kev.value.has(x))) : false;
        out.push({
          advisory: { severity: worst.severity, listed: Boolean(u.direct), ...u.needed ? {} : { dev: true }, ...used ? { exploited: true } : {} },
          id: `security:${k}`,
          check: "package",
          item: `${u.p.name} ${u.p.version}`,
          outcome: "security",
          action: bad ? "remove" : fixed ? "update" : "review",
          checked_at: today(),
          confidence: u.direct && !u.direct.exact ? "low" : "high",
          change: `${worst.severity.toLowerCase()}: ${quote(worst.summary, 140) || worst.id}${list5.length > 1 ? `, and ${list5.length - 1} more` : ""}`,
          installed: u.p.version,
          available: fixed,
          scopes: [.../* @__PURE__ */ new Set([...u.repos, ...u.samples])],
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
  for (const [r, list5] of samples) out.push({ id: `samples:${r}`, check: "package", item: `sample files in ${r}`, change: `${list5.length} package${list5.length > 1 ? "s" : ""} with known vulnerabilities, listed only in sample files`, outcome: "notice", action: "review", checked_at: today(), packages: [...list5].sort(), next: "These files are examples in an agent skill, or test fixtures. Your project doesn't install them, so nothing needs updating unless you use them for real." });
  for (const [r, list5] of majors) out.push({ id: `major:${r}`, check: "package", item: r, change: `${list5.length} direct package${list5.length > 1 ? "s are" : " is"} a major version behind`, outcome: "update", action: "review", checked_at: today(), available: [...list5].sort().join(", "), packages: [...list5].sort(), next: "Read the breaking changes before you plan any of these." });
  if (small) notes.push(`${small} direct packages have smaller updates, left out to keep this short.`);
  return { findings: out, notes };
}

// src/fix.ts
var MINUTES = 15;
var run = (cmd, args, cwd, input, shell) => {
  const env = { ...process.env, CI: "true", GIT_TERMINAL_PROMPT: "0" };
  for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"]) delete env[k];
  const r = spawnSync(cmd, args, { cwd, env, input: input ?? "", shell: shell ?? false, encoding: "utf8", timeout: MINUTES * 6e4, killSignal: "SIGKILL", maxBuffer: 64 << 20 });
  const code = r.error?.code;
  return { code: r.status, out: r.stdout ?? "", err: r.stderr ?? "", missing: code === "ENOENT", timedOut: code === "ETIMEDOUT" };
};
var Stop = class extends Error {
};
var stop = (why) => {
  throw new Stop(why);
};
var all = (r) => `${r.out}${r.err ? `
${r.err}` : ""}`;
var lastLines = (r, n = 12) => all(r).trim().split("\n").slice(-n).map((l) => `     ${quote(redact(l), 200)}`).join("\n");
var NAME = /^(?:@[\w-][\w.-]*\/)?\w[\w.-]*$/;
function route(f) {
  if (f.outcome === "unknown") return { kind: "no", why: "Nothing to fix: this could not be checked. Run the check again." };
  if (f.id.startsWith("samples:")) return { kind: "no", why: "Nothing to fix: these packages are only in sample files, which the project doesn't install." };
  if (f.id.startsWith("left:")) return { kind: "no", why: "This is not in a project. The user makes a new key, switches the old one off, and clears the place the finding names." };
  if (f.id === "waiting:exceptions") return { kind: "no", why: "These are choices in your settings, not a problem to fix. The finding says what to look at." };
  if (f.id === "waiting:packages") return { kind: "change", change: "wait", why: "Watch can add a waiting time of one day to the project's own settings, so that it counts for everyone who works on it. For all your projects at once, use the line in your own settings that the finding names." };
  if (f.outcome === "wait") return { kind: "no", why: "Too new. Wait until Watch lists it as an update." };
  if (f.check === "tooling") return { kind: "no", why: "This is part of your Claude setup or a command-line tool, not a project. Plugin updates and changed items go through approve, in your own terminal." };
  const m = f.id.match(/^security:(npm|PyPI):(.+)@([^@]+)$/);
  if (m) {
    const r = { ecosystem: m[1], name: m[2], from: m[3], to: f.available };
    if (f.action === "remove") return { ...r, kind: "hand", why: "This package is malicious. Remove it, don't update it, and replace the keys on any computer that installed it." };
    if (!f.available || !parseVersion(f.available)) return { ...r, kind: "hand", why: "No single version fixes everything reported." };
    if (!NAME.test(m[2])) return { ...r, kind: "hand", why: "Watch can't update a package with this name by itself." };
    if (isMajor(m[3], f.available)) return { ...r, kind: "hand", why: `${m[3]} to ${f.available} is a major update, so it can break code that uses it. Read its breaking changes first.` };
    return { ...r, kind: "package", why: "A small update. Watch can prepare it by itself." };
  }
  if (f.id.startsWith("secret:")) return { kind: "hand", why: "The user has to make a new key and switch the old one off. Only then move the code to an environment variable. Git keeps the old key." };
  if (f.id.startsWith("login:")) return { kind: "hand", why: "Login code. A mistake can lock people out or let them in, so it needs a close review." };
  if (f.id.startsWith("route:")) return { kind: "hand", why: "Pick one address. Who may call it is the user's decision, and a wrong check can lock people out." };
  if (f.id.startsWith("front:")) return { kind: "hand", why: "The user makes a new key and switches the old one off, because visitors may have read it. In the project, rename the setting and move the call that needs it to the server." };
  if (f.id.startsWith("env:")) return { kind: "hand", why: f.id.endsWith(":shared") ? "The user makes new keys and switches the old ones off. In the project, add the file to .gitignore and stop git from keeping it. Never show what is in it." : "Add the file to .gitignore. Never show what is in it." };
  if (f.id.startsWith("database:")) return { kind: "hand", why: "Who may see and change each table is the user's decision, and a rule that is too strict stops the app. Write a new migration or rule, never change an old migration, and never run it against the live database." };
  if (f.id.startsWith("cross:")) return { kind: "hand", why: "Ask which websites need access. Leaving one out breaks it." };
  if (f.id.startsWith("html:")) return { kind: "hand", why: "Pick one place and find out who can write that text. Cleaning it can remove formatting that is wanted." };
  if (f.id.startsWith("record:")) return { kind: "hand", why: "Pick one address. Who may see the record is the user's decision, and a wrong check can lock people out." };
  if (/^workflow:.*:unpinned$/.test(f.id)) return { kind: "change", change: "pin", why: "Watch looks up the commit that each version stands for now and writes it in, with the version as a comment. The same code keeps running." };
  if (f.id.startsWith("workflow:")) return { kind: "hand", why: "A workflow can hold keys and publish things. Agree first who should be able to start it." };
  if (f.check === "cloud") return { kind: "no", why: "This is a setting in your cloud account, not a file in a project. Change it there, or in a database migration, and check again." };
  if (/^scripts(?:-start)?:/.test(f.id)) return { kind: "hand", why: "First ask the user whether they added this code. If they did, they can accept it with approve. If not, the site was probably broken into, and taking the code out is only the first step: find out how it got in." };
  if (f.id.startsWith("files:")) return { kind: "hand", why: "The user takes the file off the live site and replaces the keys in it. In the project, only stop it from being published again." };
  if (/^keys(?:-test)?:/.test(f.id)) return { kind: "hand", why: "The user makes a new key and switches the old one off, because it has been public. In the project, move the call that needs it to the server, so that the new key never reaches the browser." };
  if (f.check === "site") return { kind: "hand", why: "Headers can stop parts of a site from working. Start with a CSP that only reports." };
  if (f.id.startsWith("major:")) return { kind: "hand", why: "Pick one package. Each major update is a fix of its own." };
  return { kind: "hand", why: "This changes code, so the change has to be agreed first." };
}
var sensitive = (f) => /^(?:workflow:(?!.*:unpinned$)|(?:secret|login|route|database|front|env|cross|html|record|files|keys|keys-test|scripts|scripts-start):)/.test(f.id);
function projects(f, repos, only) {
  if (only) return repos.filter((r) => r === only);
  const at2 = f.id.match(/^(?:secret|login|route|workflow|database|front|env|cross|html|record):(.+)$/)?.[1];
  if (at2) return repos.filter((r) => at2.startsWith(`${r}:`));
  if (f.id === "waiting:packages") return repos.filter((r) => f.entries?.some((e) => e.startsWith(`${basename7(r)} (`) || e.startsWith(`${basename7(r)}/`)));
  const names = /* @__PURE__ */ new Set([...f.scopes ?? [], ...(f.matches ?? []).map((m) => m.repo), ...f.id.startsWith("major:") ? [f.item] : []]);
  return repos.filter((r) => names.has(basename7(r)));
}
var inGit = (folder) => {
  for (let d = folder; ; d = dirname4(d)) {
    if (existsSync8(join14(d, ".git"))) return true;
    if (dirname4(d) === d) return false;
  }
};
function noStart(f, repos = loadConfig().repos) {
  const mine = projects(f, repos);
  return mine.length && !mine.some(inGit) ? "the project's folder isn't in git, so there is no branch to put a fix on. If the repository is a folder inside it, watch that folder too" : void 0;
}
var WANTED = ["test", "lint", "typecheck", "type-check", "check-types", "build"];
var RISKY = /migrat|deploy|publish|\brelease\b|db[: ]push|db[: ]seed|db[: ]reset|--prod\b/i;
function scriptText(scripts, name, seen = /* @__PURE__ */ new Set()) {
  if (seen.has(name)) return "";
  seen.add(name);
  const own2 = ["pre" + name, name, "post" + name].map((n) => scripts[n]).filter((x) => typeof x === "string").join("\n");
  return [own2, ...Object.keys(scripts).filter((n) => new RegExp(`(?:run|run-s|run-p|npm|pnpm|yarn|bun|npm-run-all|concurrently)\\b[^\\n]*(?<![\\w:-])${n.replace(/[$.*+?()[\]{}|^\\]/g, "\\$&")}(?![\\w:-])`).test(own2)).map((n) => scriptText(scripts, n, seen))].join("\n");
}
var MANAGER = { "package-lock.json": "npm", "npm-shrinkwrap.json": "npm", "pnpm-lock.yaml": "pnpm", "yarn.lock": "yarn", "bun.lock": "bun", "uv.lock": "uv", "poetry.lock": "poetry" };
var folderOf2 = (f) => dirname4(f) === "." ? "" : dirname4(f);
function nearest(files, from, want) {
  for (let d = from; ; d = folderOf2(d)) {
    const hit = files.find((f) => folderOf2(f) === d && want(basename7(f)));
    if (hit || !d) return hit;
  }
}
var install = (root, lock2) => {
  switch (MANAGER[basename7(lock2)]) {
    case "npm":
      return ["npm", "ci", "--no-audit", "--no-fund"];
    case "pnpm":
      return ["pnpm", "install", "--frozen-lockfile"];
    case "yarn":
      return ["yarn", "install", readFileSync9(join14(root, lock2), "utf8").includes("__metadata:") ? "--immutable" : "--frozen-lockfile"];
    case "bun":
      return ["bun", "install", "--frozen-lockfile"];
    case "uv":
      return ["uv", "sync", "--frozen"];
    default:
      return ["poetry", "install"];
  }
};
function findChecks(root, files, near) {
  const real3 = files.filter((f) => !isSample(f)), locks = /* @__PURE__ */ new Set(), manifests = /* @__PURE__ */ new Set(), skipped = [], checks = [];
  for (const f of near.length ? near : [""]) {
    const at2 = f ? folderOf2(f) : "", lock2 = LOCKS.has(basename7(f)) ? f : nearest(real3, at2, (b) => LOCKS.has(b)), manifest = nearest(real3, at2, (b) => b === "package.json");
    if (manifest) manifests.add(manifest);
    if (lock2) {
      locks.add(lock2);
      const top = nearest(real3, folderOf2(lock2), (b) => b === "package.json");
      if (top) manifests.add(top);
    }
  }
  for (const m of manifests) {
    const scripts = (readJson(join14(root, m)) ?? {}).scripts, lock2 = nearest(real3, folderOf2(m), (b) => LOCKS.has(b) && !["uv", "poetry"].includes(MANAGER[b])), pm = lock2 ? MANAGER[basename7(lock2)] : "npm";
    if (!isObject(scripts)) continue;
    for (const s of WANTED) {
      if (typeof scripts[s] !== "string" || /no test specified/.test(scripts[s])) continue;
      const label2 = `${folderOf2(m) ? `${folderOf2(m)}: ` : ""}${s}`;
      if (RISKY.test(scriptText(scripts, s))) {
        skipped.push(`${label2} (it may deploy, publish or change a database)`);
        continue;
      }
      checks.push({ dir: folderOf2(m), label: label2, cmd: [pm, "run", s] });
    }
  }
  const python = [...locks].find((l) => ["uv", "poetry"].includes(MANAGER[basename7(l)]));
  if (python && real3.some((f) => /(^|\/)(?:test_[^/]+|[^/]+_test)\.py$/.test(f))) checks.push({ dir: folderOf2(python), label: "pytest", cmd: MANAGER[basename7(python)] === "uv" ? ["uv", "run", "--frozen", "pytest"] : ["poetry", "run", "pytest"] });
  return { installs: [...locks].map((l) => ({ dir: folderOf2(l), label: `install (${l})`, cmd: install(root, l) })), checks, skipped };
}
var SECTIONS = ["dependencies", "devDependencies", "optionalDependencies"];
function setVersion(body, name, to) {
  let out = body;
  for (const s of SECTIONS) {
    const open3 = out.search(new RegExp(`"${s}"\\s*:\\s*\\{`));
    if (open3 < 0) continue;
    const from = out.indexOf("{", open3), end = out.indexOf("}", from);
    const part = out.slice(from, end).replace(new RegExp(`("${name.replace(/[.]/g, "\\.")}"\\s*:\\s*")([^"]*)(")`), (all2, a, range, z) => {
      const v = to(range);
      return v === null ? all2 : `${a}${v}${z}`;
    });
    out = out.slice(0, from) + part + out.slice(end);
  }
  return out;
}
var PLAIN = /^([~^=v]?)(\d+\.\d+\.\d+[\w.+-]*)$/;
var has = (root, lock2, r, version = r.from) => parseLock(lock2, readFileSync9(join14(root, lock2), "utf8")).all.some((p) => p.name.toLowerCase() === r.name.toLowerCase() && p.version === version);
var versionsIn = (root, lock2, r) => parseLock(lock2, readFileSync9(join14(root, lock2), "utf8")).all.filter((p) => p.name.toLowerCase() === r.name.toLowerCase()).map((p) => p.version);
var RELOCK = {
  npm: ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"],
  pnpm: ["install", "--lockfile-only", "--ignore-scripts", "--no-frozen-lockfile"],
  yarn: ["install", "--mode=update-lockfile", "--no-immutable"],
  bun: ["install", "--lockfile-only", "--ignore-scripts"]
};
function wantedBy(root, lock2, name) {
  const packages = readJson(join14(root, lock2))?.packages;
  if (!isObject(packages)) return [];
  return Object.entries(packages).flatMap(([p, v]) => {
    const range = isObject(v) && isObject(v.dependencies) ? v.dependencies[name] : void 0;
    return p && typeof range === "string" && isObject(v) ? [`${p.slice(p.lastIndexOf("node_modules/") + 13)} ${v.version} wants ${range}`] : [];
  });
}
function applyPackage(root, files, r, go) {
  const real3 = files.filter((f) => !isSample(f)), locks = real3.filter((f) => LOCKS.has(basename7(f)) && r.ecosystem === "PyPI" === ["uv", "poetry"].includes(MANAGER[basename7(f)]) && has(root, f, r));
  const write = (f, body) => writeFileSync5(join14(root, f), body), read4 = (f) => readFileSync9(join14(root, f), "utf8");
  let done = 0;
  if (r.ecosystem === "PyPI") for (const f of real3.filter((x) => /(^|\/)requirements[\w.-]*\.txt$/.test(x))) {
    const old = read4(f), now = old.replace(new RegExp(`^(\\s*${r.name.replace(/[-_.]+/g, "[-_.]+")}(?:\\[[^\\]]*\\])?\\s*==\\s*)${r.from.replace(/[.+]/g, "\\$&")}(?![\\w.+!-])`, "gim"), `$1${r.to}`);
    if (old === now) continue;
    if (/--hash=/.test(old)) return `${f} pins file hashes, so it has to be made again with the tool that wrote it`;
    write(f, now);
    done++;
  }
  for (const lock2 of locks) {
    const pm = MANAGER[basename7(lock2)], cwd = join14(root, folderOf2(lock2)), was = new Set(versionsIn(root, lock2, r));
    const tool = (args) => {
      const x = go(pm, args, cwd);
      return x.missing ? `${pm} is not installed here` : x.code === 0 ? null : `${pm} ${args[0]} stopped with an error:
${lastLines(x)}`;
    };
    if (pm === "uv") {
      const e = tool(["lock", "--upgrade-package", `${r.name}==${r.to}`]);
      if (e) return e;
    } else if (pm === "poetry") {
      const e = tool(["update", r.name, "--lock"]);
      if (e) return e;
    } else {
      if (pm === "yarn") {
        if (!/^__metadata:/m.test(read4(lock2))) return `${lock2} is from Yarn 1, which can't change a lock file without installing the packages first`;
        if (files.some((f) => /(^|\/)(?:\.pnp\.c?js$|\.yarn\/cache\/)/.test(f))) return "the project keeps Yarn's installed packages in git, so they have to be changed with it";
      }
      const relock = () => tool(RELOCK[pm]);
      const manifests = real3.filter((f) => basename7(f) === "package.json" && nearest(real3, folderOf2(f), (b) => LOCKS.has(b)) === lock2), before = /* @__PURE__ */ new Map();
      for (const f of manifests) {
        const ranges = [], old = read4(f);
        setVersion(old, r.name, (x) => {
          ranges.push(x);
          return null;
        });
        if (!ranges.length) continue;
        const odd = ranges.find((x) => {
          const m = x.match(PLAIN);
          return !m || isMajor(m[2], r.to) && compare(m[2], r.to) < 0;
        });
        if (odd) return `${f} asks for ${r.name} as "${quote(odd, 60)}", which Watch won't change by itself`;
        if (ranges.some((x) => compare(x.match(PLAIN)[2], r.to) < 0)) before.set(f, old);
      }
      if (before.size) {
        const older = (x) => compare(x.match(PLAIN)[2], r.to) < 0;
        for (const [f, old] of before) write(f, setVersion(old, r.name, (x) => older(x) ? r.to : null));
        let e = relock();
        if (e) return e;
        for (const [f, old] of before) write(f, setVersion(old, r.name, (x) => older(x) ? `${x.match(PLAIN)[1]}${r.to}` : null));
        e = relock();
        if (e) return e;
      }
      const deep = pm === "npm" ? ["update", r.name, "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"] : pm === "yarn" ? ["up", "-R", r.name, "--mode=update-lockfile"] : pm === "bun" ? ["update", r.name, "--lockfile-only", "--ignore-scripts"] : null;
      if (deep && has(root, lock2, r)) {
        const e = tool(deep);
        if (e) return e;
      }
    }
    const jump = versionsIn(root, lock2, r).find((v) => !was.has(v) && isMajor(r.from, v));
    if (jump) return `${r.name} would go to ${jump}, a major version`;
    if (has(root, lock2, r)) {
      const by = pm === "npm" ? wantedBy(root, lock2, r.name) : [];
      return `${pm === "poetry" ? "the project or " : ""}other packages still hold ${r.name} at ${r.from}${by.length ? `: ${by.slice(0, 6).map((x) => quote(x, 120)).join("; ")}` : ""}`;
    }
    done++;
  }
  return done ? null : "it isn't pinned in a file Watch can change";
}
var store = () => join14(stateDir(), "fixes.json");
var load = () => {
  const x = readJson(store());
  return Array.isArray(x) ? x : [];
};
var save = (f) => writeJson(store(), [...load().filter((x) => x.name !== f.name), f]);
var slug = (s) => s.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/\.{2,}/g, ".").replace(/^[-.]+|[-.]+$/g, "").slice(0, 50).replace(/[-.]+$/, "");
var key = (p) => `${p.ecosystem}:${p.name}@${p.version}`;
var real = (ps) => ps.filter((p) => !p.sample).map(key);
var nowAt = (root, r) => [...new Set(readRepo(root).locked.filter((p) => !p.sample && p.ecosystem === r.ecosystem && p.name.toLowerCase() === r.name.toLowerCase() && (compare(p.version, r.to) ?? 0) >= 0).map((p) => p.version))].join(", ") || r.to;
function installScripts(root, files) {
  return files.filter((f) => MANAGER[basename7(f)] === "npm" && !isSample(f)).flatMap((f) => {
    const ps = readJson(join14(root, f))?.packages;
    return isObject(ps) ? Object.entries(ps).filter(([p, v]) => p && isObject(v) && v.hasInstallScript).map(([p, v]) => `${p.slice(p.lastIndexOf("node_modules/") + 13)}@${v.version}`) : [];
  });
}
function gitIn(go, cwd) {
  const maybe = (...args) => {
    const r = go("git", args, cwd);
    return r.code === 0 ? r.out.trim() : null;
  };
  return { maybe, must: (...args) => {
    const r = go("git", args, cwd);
    return r.code === 0 ? r.out.trim() : stop(`git ${args[0]} failed:
${lastLines(r)}`);
  } };
}
function runChecks(fix2, when2, go, say2) {
  const out = {}, logs = join14(stateDir(), "fixes", `${fix2.name}-logs`);
  mkdirSync6(logs, { recursive: true, mode: 448 });
  let ready = true;
  for (const c of [...fix2.installs, ...fix2.checks]) {
    const setup = fix2.installs.includes(c), at2 = join14(fix2.dir, fix2.prefix, c.dir);
    if (!setup && !ready) {
      out[c.label] = "not run";
      continue;
    }
    const r = c.shell ? go(c.cmd[0], [], at2, void 0, true) : go(c.cmd[0], c.cmd.slice(1), at2);
    out[c.label] = r.missing ? "not run" : r.timedOut ? "timed out" : r.code === 0 ? "passed" : "failed";
    const log = join14(logs, `${when2}-${slug(c.label)}.log`);
    writeFileSync5(log, all(r), { mode: 384 });
    say2(`  ${c.label}: ${r.missing ? `not run, ${c.cmd[0]} is not installed here` : out[c.label]}${["failed", "timed out"].includes(out[c.label]) ? `. Log: ${tilde(log)}` : ""}`);
    if (setup && out[c.label] !== "passed") ready = false;
  }
  return out;
}
function own(fix2, go) {
  const g = gitIn(go, fix2.dir), top = existsSync8(join14(fix2.dir, ".git")) ? g.maybe("rev-parse", "--show-toplevel") : null;
  if (!top || realpathSync2(top) !== realpathSync2(fix2.dir) || dirname4(fix2.dir) !== join14(stateDir(), "fixes")) stop(`Watch's copy in ${tilde(fix2.dir)} is missing or damaged. Look at it, then remove it.`);
  return g;
}
function discard(fix2, go) {
  if (dirname4(fix2.dir) !== join14(stateDir(), "fixes") || !fix2.branch.startsWith("watch/")) stop(`Not Watch's own copy: ${tilde(fix2.dir)}`);
  const g = gitIn(go, fix2.project);
  if (existsSync8(fix2.dir)) g.maybe("worktree", "remove", "--force", fix2.dir);
  g.maybe("worktree", "prune");
  if (g.maybe("rev-parse", "--verify", "-q", `refs/remotes/origin/${fix2.branch}`) === null) g.maybe("branch", "-D", fix2.branch);
  rmSync5(`${fix2.dir}-logs`, { recursive: true, force: true });
  writeJson(store(), load().filter((x) => x.name !== fix2.name));
}
function tidy(fix2, go) {
  const g = own(fix2, go);
  g.must("checkout-index", "-a", "-f");
  g.must("clean", "-fdq");
}
var worse = (before, after) => Object.keys(after).filter((k) => after[k] !== "passed" && before[k] === "passed");
function pick(n) {
  const s = loadScan();
  if (!s) return stop("Nothing has been checked yet. Run a check first.");
  return (/^\d+$/.test(n) ? s.findings[Number(n) - 1] : void 0) ?? stop(`No finding ${quote(n, 20)} in the last check. See: list`);
}
function target(f, only) {
  const repos = loadConfig().repos, found = projects(f, repos, only);
  if (found.length === 1) return found[0];
  return stop(only ? `Not a watched project: ${tilde(only)}` : `Say which project, with --in <folder>:
${(found.length ? found : repos).map((r) => `  ${tilde(r)}`).join("\n")}`);
}
async function goodVersion(f, get3, minDays = 0) {
  const r = route(f);
  if (r.kind !== "package") return { finding: f };
  const info = await (r.ecosystem === "npm" ? npmInfo(r.name, get3) : pypiInfo(r.name, get3));
  if (!info.ok) return stop(`Could not look up the versions of ${r.name}: ${info.error}. Try again later.`);
  const list5 = info.value.versions.filter((v) => isStable(v.version) && !isMajor(r.from, v.version) && (compare(v.version, r.to) ?? -1) >= 0).sort((a2, b) => compare(a2.version, b.version) ?? 0), old = (v) => !minDays || v.date !== void 0 && daysSince(v.date) >= minDays, usable = list5.filter((v) => !v.deprecated && old(v)).slice(0, 100);
  if (!usable.length && list5.some((v) => !v.deprecated)) return { finding: { ...f, available: void 0 }, why: `The fixed version of ${r.name} is less than a day old.`, young: true };
  const a = usable.length ? await advisories(usable.map((v) => ({ ecosystem: r.ecosystem, name: r.name, version: v.version })), pickFix, get3) : null;
  if (a && !a.ok) return stop(`Could not look up the versions of ${r.name}: osv.dev: ${a.error}. Try again later.`);
  if (a?.ok && a.value.incomplete) stop(`Could not look up the versions of ${r.name}: ${a.value.incomplete}. Try again later.`);
  const good = usable.find((v) => !(a?.ok && a.value.found.has(`${r.ecosystem}:${r.name}@${v.version}`)))?.version;
  if (!good) return { finding: { ...f, available: void 0 }, why: `Every version of ${r.name} from ${r.to} on, up to the next major one, is withdrawn or has a known vulnerability.` };
  return { finding: { ...f, available: good }, why: good === r.to ? void 0 : `Not ${r.to}, where the reported problem is fixed: ${list5.find((v) => v.version === r.to)?.deprecated ? "that release is marked as withdrawn or deprecated" : "that release is not available or has a known vulnerability of its own"}.` };
}
function canOpen(project, go) {
  const url = gitIn(go, project).maybe("remote", "get-url", "origin"), github = url && slugOf(url);
  if (!github) return "Pull request: no. This project has no origin on github.com, so the fix stays on this computer.";
  const r = go("gh", ["repo", "view", github, "--json", "visibility", "--jq", ".visibility"], project);
  if (r.missing) return "Pull request: not yet. GitHub's command-line tool, gh, is not installed. Without it the fix stays on this computer.";
  if (r.code !== 0) return "Pull request: not yet. GitHub's command-line tool, gh, is signed out or can't see this project. Without it the fix stays on this computer.";
  return "Pull request: yes, with the user's own GitHub sign-in in gh.";
}
async function plan(n, only, go, get3, say2) {
  const { finding: f, why } = await goodVersion(pick(n), get3), r = route(f);
  say2(`${quote(f.item, 140)}: ${quote(f.change, 400)}`);
  if (r.kind === "no") {
    say2(r.why);
    return;
  }
  const project = target(f, only);
  say2(`Project: ${tilde(project)}`);
  if (!inGit(project)) {
    say2(`Watch can't prepare this: ${noStart(f, [project])}.`);
    return;
  }
  if (r.kind === "package") say2(`Change: ${r.name} ${r.from} to ${r.to}`);
  if (r.kind === "change") for (const e of f.entries ?? []) say2(`  ${quote(e, 200)}`);
  if (why) say2(why);
  say2(r.why);
  if (f.source_url) say2(`Source: ${f.source_url}`);
  say2(canOpen(project, go));
  say2(r.kind === "package" || r.kind === "change" ? "Go ahead: fix start" : "Ask first: agree the change with the user before fix start.");
}
function origin(project, id, go, say2) {
  const here = gitIn(go, project), top = here.maybe("rev-parse", "--show-toplevel");
  if (!top) return stop(`${tilde(project)} is not in git, so there is no branch to put a fix on.`);
  const prefix = here.must("rev-parse", "--show-prefix").replace(/\/$/, ""), name = `${slug(basename7(project))}-${id}`, branch = `watch/${id}`, dir = join14(stateDir(), "fixes", name);
  const open3 = load().find((x) => x.name === name);
  if (open3) stop(`Already started: ${name}, in ${tilde(open3.dir)}${open3.pr ? `. Pull request: ${open3.pr}` : ""}. To start over: fix drop ${name}`);
  if (existsSync8(dir)) stop(`${tilde(dir)} is in the way. Look at it, then move it.`);
  if (here.maybe("rev-parse", "--verify", "-q", `refs/heads/${branch}`)) stop(`The branch ${branch} exists already. Look at it first.`);
  const url = here.maybe("remote", "get-url", "origin");
  let base, baseBranch;
  if (url) {
    const refs = here.maybe("ls-remote", "--symref", "origin", "HEAD", `refs/heads/${branch}`);
    if (refs === null) return stop("Could not reach the project's origin, so its newest version is unknown.");
    if (refs.includes(`refs/heads/${branch}
`) || refs.endsWith(`refs/heads/${branch}`)) stop(`${branch} is on origin already. Someone may have prepared this fix.`);
    baseBranch = refs.match(/^ref: refs\/heads\/(\S+)\s+HEAD/m)?.[1] ?? stop("Could not tell which branch of origin is the main one.");
    here.must("fetch", "--no-tags", "origin", `+refs/heads/${baseBranch}:refs/remotes/origin/${baseBranch}`);
    base = here.must("rev-parse", `refs/remotes/origin/${baseBranch}`);
  } else {
    base = here.must("rev-parse", "HEAD");
    baseBranch = here.maybe("symbolic-ref", "--short", "HEAD") ?? "HEAD";
    say2("This project has no origin, so the fix starts from its last commit and can't become a pull request.");
  }
  const github = url?.match(/^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1];
  const make = () => {
    mkdirSync6(dirname4(dir), { recursive: true, mode: 448 });
    here.must("worktree", "add", "-q", "-b", branch, dir, base);
  }, undo = () => {
    here.maybe("worktree", "remove", "--force", dir);
    here.maybe("branch", "-D", branch);
  };
  return { prefix, name, branch, dir, base, baseBranch, github, make, undo };
}
async function start(n, only, extra, go, get3, say2) {
  const { finding: f, why: chosen } = await goodVersion(pick(n), get3), r = route(f);
  if (chosen) say2(chosen);
  if (r.kind === "no") stop(r.why);
  const project = target(f, only), { prefix, name, branch, dir, base, baseBranch, github, make, undo } = origin(project, slug(r.kind === "package" ? `${r.name}-${r.to}` : f.item) || "fix", go, say2);
  if (github && r.name) {
    const prs = go("gh", ["pr", "list", "--repo", github, "--state", "open", "--search", `${r.name} in:title`, "--json", "url,title", "--limit", "5"], project);
    let list5 = null;
    try {
      list5 = prs.code === 0 ? JSON.parse(prs.out) : null;
    } catch {
    }
    say2(list5 === null ? "Could not look for an open pull request about this package." : list5.length ? `Open pull requests that may already fix this: ${list5.map((p) => `${p.url} (${quote(p.title, 80)})`).join(", ")}` : "No open pull request names this package.");
  }
  make();
  const root = join14(dir, prefix);
  try {
    if (!existsSync8(root)) stop(`${baseBranch} on origin has no ${prefix}, so there is nothing to fix there.`);
    const repo = readRepo(root), end = f.id.match(/^(?:secret|login|route|workflow|database|front|env|cross|html|record):/) ? f.id.slice(f.id.indexOf(`${project}:`) + project.length) : "";
    const there = r.name ? real(repo.locked).includes(`${r.ecosystem}:${r.name}@${r.from}`) : end ? [...checkSecrets([repo]), ...checkLogins([repo]), ...checkRoutes([repo]), ...checkWorkflows([repo])].some((x) => x.id.endsWith(`${root}${end}`)) : true;
    if (!there) stop(repo.problems.length ? `Could not tell whether ${baseBranch} still has this: ${repo.problems.join(", ")}.` : `The newest ${baseBranch} doesn't have this problem. Your folder may be behind it, or the change isn't shared yet.`);
    const near = r.name ? repo.files.filter((x) => LOCKS.has(basename7(x)) && !isSample(x) && has(root, x, r) || r.ecosystem === "PyPI" && /(^|\/)requirements[\w.-]*\.txt$/.test(x)) : r.change === "wait" ? repo.files.filter((x) => LOCKS.has(basename7(x)) && !isSample(x)) : [...new Set((f.matches ?? []).filter((m) => m.repo === basename7(project)).map((m) => m.file))];
    const found = findChecks(root, repo.files, near);
    const fix2 = { name, finding: f, project, dir, prefix, branch, base, baseBranch, github, auto: false, installs: found.installs, checks: [...found.checks, ...extra.map((c) => ({ dir: "", label: c, cmd: [c], shell: true }))], skipped: found.skipped, before: {}, locked: real(repo.locked), scripts: installScripts(root, repo.files), started: (/* @__PURE__ */ new Date()).toISOString() };
    say2(`Working in ${tilde(root)}, on ${branch}, from ${baseBranch} at ${base.slice(0, 7)}.
The project's checks before the fix:`);
    if (f.action === "remove") {
      say2("  Not run, because installing this package could run it.");
      fix2.before = {};
    } else fix2.before = runChecks(fix2, "before", go, say2);
    for (const s of fix2.skipped) say2(`  Skipped: ${s}`);
    if (!fix2.checks.length) say2("  None found. Without tests, nobody knows whether the fix breaks something.");
    tidy(fix2, go);
    if (r.kind === "package") {
      const why = applyPackage(root, repo.files, r, go);
      if (why) {
        gitIn(go, dir).must("reset", "-q", "--hard", base);
        say2(`Not changed by itself: ${why}.
Make the change by hand in that folder, after agreeing it with the user. Then: fix test ${name}`);
      } else {
        fix2.auto = true;
        fix2.now = nowAt(root, r);
        say2(`Updated ${r.name} to ${fix2.now}. Next: fix test ${name}`);
      }
    } else if (r.kind === "change") {
      const x = r.change === "pin" ? pinActions(repo, go) : await addWaiting(repo, go);
      for (const l of x.left) say2(`Left as it is: ${quote(l, 240)}`);
      if (!x.done.length) stop("Watch changed nothing, because each of these needs your decision.");
      fix2.auto = true;
      fix2.changed = x;
      for (const d of x.done) say2(`Changed: ${quote(d, 240)}`);
      say2(`Next: fix test ${name}`);
    } else say2(`${r.why}
Make the change in that folder. Then: fix test ${name}`);
    save(fix2);
  } catch (e) {
    undo();
    throw e;
  }
}
function current(name) {
  const open3 = load();
  if (!name && open3.length === 1) return open3[0];
  return open3.find((x) => x.name === name) ?? stop(open3.length ? `Which fix?
${open3.map((x) => `  ${x.name}`).join("\n")}` : "No fix has been started.");
}
async function check(fix2, go, f, say2) {
  const g = own(fix2, go), root = join14(fix2.dir, fix2.prefix), notes = [];
  delete fix2.tested;
  save(fix2);
  g.must("add", "-A");
  const tree = g.must("write-tree");
  if (tree === g.must("rev-parse", `${fix2.base}^{tree}`)) stop("Nothing has been changed yet.");
  say2(`Files changed:
${g.must("diff", "--cached", "--stat", fix2.base)}`);
  const repo = readRepo(root), old = new Set(fix2.locked), added = repo.locked.filter((p) => !p.sample && !old.has(key(p)));
  if (repo.problems.length) stop(`Could not read: ${repo.problems.join(", ")}`);
  let clean = true;
  if (added.length) {
    const own2 = privateScopes([fix2.project]), hidden2 = (p) => isPrivate(p.name, [...loadConfig().private, ...own2.patterns]) || p.ecosystem === "npm" && own2.everything, ask3 = added.filter((p) => !hidden2(p));
    if (ask3.length < added.length) {
      clean = false;
      notes.push(`${added.length - ask3.length} new package versions are private, so they were not looked up.`);
    }
    const a = ask3.length ? await advisories(ask3, pickFix, f) : null;
    if (a && !a.ok) return stop(`Nothing was installed: osv.dev could not be asked about the new versions (${a.error}). Try again later.`);
    if (a?.ok) {
      if (a.value.incomplete) stop(`Nothing was installed: ${a.value.incomplete}. Try again later.`);
      for (const [k, list5] of a.value.found) {
        if (list5.some((x) => x.severity === "MALICIOUS")) stop(`Nothing was installed: ${quote(k, 120)} is reported as malicious.`);
        clean = false;
        notes.push(`${quote(k, 120)} has known vulnerabilities of its own: ${list5.map((x) => x.id).join(", ")}.`);
      }
    }
    if (fix2.alone) for (const p of ask3) {
      const info = await (p.ecosystem === "npm" ? npmInfo(p.name, f) : pypiInfo(p.name, f)), date = info.ok ? info.value.versions.find((v) => v.version === p.version)?.date : void 0;
      if (!date) stop(`Nothing was installed: the age of ${quote(key(p), 120)} is unknown.`);
      else if (daysSince(date) < 1) stop(`Nothing was installed: ${quote(key(p), 120)} is less than a day old.`);
    }
    const scripts = installScripts(root, repo.files).filter((x) => !fix2.scripts.includes(x) && added.some((p) => key(p) === `npm:${x}`));
    if (scripts.length) notes.push(`These new versions run a script when installed: ${scripts.map((x) => quote(x, 80)).join(", ")}.`);
  }
  const left = real(repo.locked);
  for (const r of [fix2.finding, ...fix2.also ?? []].map(route)) if (r.name && left.includes(`${r.ecosystem}:${r.name}@${r.from}`)) stop(`${r.name} ${r.from} is still there.`);
  if (fix2.changed) {
    const again = route(fix2.finding).change === "pin" ? checkWorkflows([repo]).find((x) => x.id.endsWith(":unpinned")) : (await checkCooldown([repo])).find((x) => x.id === "waiting:packages"), open3 = again?.entries?.length ?? 0;
    if (open3 > fix2.changed.left.length) stop("Watch's own check still finds what this was meant to fix.");
  }
  say2("The project's checks after the fix:");
  const after = runChecks(fix2, "after", go, say2), bad = worse(fix2.before, after);
  tidy(fix2, go);
  for (const n of notes) say2(n);
  fix2.tested = { tree, after, notes, clean };
  save(fix2);
  if (bad.length) {
    say2(`Worked before the fix and doesn't now: ${bad.join(", ")}. Correct the fix and test again, or stop. No pull request can be opened like this.`);
    return 1;
  }
  say2(`Nothing that worked before is broken.${clean ? "" : " Because of the notes above, the pull request will be a draft. Tell the user about them first."} Next: fix pr ${fix2.name}`);
  return 0;
}
var WHY = {
  pin: "Each action now names the exact commit that its version stood for when this was prepared, so the same code keeps running and nobody can swap it. Updates no longer arrive by themselves: Dependabot and Renovate can propose them, and read the version in the comment. If an action had already been tampered with, this keeps that code, so look at the release if you have a doubt.",
  wait: "New package versions now wait a day before anyone who works on this project installs them, because most stolen packages are found within hours. An urgent fix waits too. Everyone, and the build server, needs a version of the package manager that knows the setting: npm 11.10, pnpm 10.16, Yarn 4.10, Bun 1.3, uv 0.9.17 or Poetry 2.4. An older uv or Yarn stops with an error, and the others may ignore it."
};
function prBody(fix2, note2, files, added, removed) {
  const f = fix2.finding, t = fix2.tested, repo = basename7(fix2.project), every = [f, ...fix2.also ?? []], out = ["## What this fixes", ""];
  if (every.length === 1) out.push(`${quote(f.item, 140)}: ${quote(f.change, 400)}`, ...f.source_url ? ["", `Source: ${f.source_url}`] : []);
  else out.push("| Package | Fixed in | Problem |", "| --- | --- | --- |", ...every.map((x) => `| ${quote(x.item, 140)} | ${quote(x.available, 60)} | ${quote(x.change, 200)}${x.source_url ? ` ([source](${x.source_url}))` : ""} |`));
  const where = (f.matches ?? []).filter((m) => m.repo === repo).slice(0, 10);
  if (where.length) out.push("", `Found in: ${where.map((m) => `${quote(m.file, 160)}:${m.line}`).join(", ")}`);
  if (fix2.changed) {
    out.push("", "## What changed", "", ...fix2.changed.done.map((x) => `- ${quote(x, 240)}`), "", WHY[route(f).change]);
    if (fix2.changed.left.length) out.push("", "Left as they are:", "", ...fix2.changed.left.map((x) => `- ${quote(x, 240)}`));
  }
  if (note2) out.push("", note2.trim());
  if (added.length || removed.length) {
    const some = (xs) => xs.slice(0, 30).map((x) => quote(x.replace(/^\w+:/, ""), 100)).join(", ") + (xs.length > 30 ? `, and ${xs.length - 30} more` : "");
    out.push("", "## Package versions", "", ...removed.length ? [`- Gone: ${some(removed)}`] : [], ...added.length ? [`- New: ${some(added)}`] : []);
  }
  out.push("", "## Checks", "");
  const labels = [...fix2.installs, ...fix2.checks].map((c) => c.label);
  if (labels.length) out.push("| Check | Before | After |", "| --- | --- | --- |", ...labels.map((l) => `| ${quote(l, 80)} | ${fix2.before[l] ?? "not run"} | ${t.after[l] ?? "not run"} |`));
  if (!fix2.checks.length) out.push(`${labels.length ? "\n" : ""}No tests, lint or build were found, so nothing shows whether this breaks something.`);
  else if (!tested(fix2)) out.push("", "No test of this project passed on this change, so check by hand that it works.");
  for (const s of fix2.skipped) out.push("", `Not run: ${quote(s, 200)}`);
  const tests = files.filter((x) => /(^|\/)(tests?|specs?|__tests__|e2e)\/|[._-](test|spec)\.|(^|\/)test_[^/]*$/i.test(x));
  if (tests.length) out.push("", `This also changes tests: ${tests.slice(0, 10).map((x) => quote(x, 120)).join(", ")}`);
  for (const n of t.notes) out.push("", quote(n, 400));
  out.push("", "---", `Prepared ${fix2.alone ? "automatically " : ""}with [MaxWatch](https://github.com/maxme-dev/maxwatch). Read it before you merge. Merging may put a site live.`);
  return out.join("\n") + "\n";
}
var tested = (fix2) => fix2.checks.some((c) => /(^|: )test$|^pytest$/.test(c.label) && fix2.tested?.after[c.label] === "passed");
function pullRequest(fix2, title2, note2, go, say2) {
  if (fix2.pr) stop(`It has a pull request already: ${fix2.pr}`);
  const g = own(fix2, go), r = route(fix2.finding), t = fix2.tested ?? stop(`Test it first: fix test ${fix2.name}`);
  const head2 = title2 ?? (fix2.auto && fix2.also?.length ? `Update ${fix2.also.length + 1} packages with known vulnerabilities` : fix2.changed ? r.change === "pin" ? "Fix the versions of outside GitHub Actions" : "Wait a day before installing new package versions" : fix2.auto ? `Update ${r.name} from ${r.from} to ${fix2.now ?? r.to}` : stop('Give it a title: --title "..."'));
  if (worse(fix2.before, t.after).length) stop(`Worked before the fix and doesn't now: ${worse(fix2.before, t.after).join(", ")}. Nothing was pushed.`);
  if (g.must("symbolic-ref", "--short", "HEAD") !== fix2.branch) stop(`The folder is no longer on ${fix2.branch}.`);
  if (g.maybe("diff", "--quiet") === null || g.must("ls-files", "--others", "--exclude-standard") || g.must("write-tree") !== t.tree) stop(`Something changed after the test. Run it again: fix test ${fix2.name}`);
  const diff = g.must("diff", "--cached", "--no-ext-diff", "--no-textconv", fix2.base), lines = [...diff.split("\n").filter((l) => l.startsWith("+")), head2, note2 ?? ""];
  if (lines.some((l) => secretsIn(l).some((s) => s.sure))) stop("The change or its text holds what looks like a real key. Nothing was committed or pushed.");
  const seen = fix2.github ? go("gh", ["repo", "view", fix2.github, "--json", "visibility", "--jq", ".visibility"], fix2.dir) : void 0;
  const hidden2 = seen?.code === 0 && /^(?:PRIVATE|INTERNAL)$/.test(seen.out.trim()), as = [];
  const shown2 = (email) => /@users\.noreply\.github\.com$/.test(email) || (g.maybe("log", "--format=%ae%n%ce", fix2.base) ?? "").split("\n").includes(email);
  if (seen?.code === 0 && !hidden2 && !shown2(g.maybe("config", "user.email") ?? "")) {
    const me = go("gh", ["api", "user", "--jq", '"\\(.id)+\\(.login)@users.noreply.github.com"'], fix2.dir).out.trim();
    if (!/^\d+\+[\w-]+(?:\[bot\])?@users\.noreply\.github\.com$/.test(me)) stop("This project is public and your git address isn't in it yet. Watch could not get your GitHub no-reply address, so it committed nothing. Set one for this project: git config user.email <address>");
    as.push("-c", `user.email=${me}`);
    say2("The project is public, so the commit uses your GitHub no-reply address.");
  }
  if (g.must("rev-parse", "HEAD^{tree}") !== t.tree) g.must(...as, "commit", "-q", "-m", head2, "-m", "Prepared with MaxWatch.");
  if (g.must("rev-parse", "HEAD^{tree}") !== t.tree) stop(`A commit hook changed the files. Test again: fix test ${fix2.name}`);
  const kept = `The fix is committed on ${fix2.branch}, on this computer only.`;
  if (!fix2.github) return say2(`${kept} This project has no origin on github.com, so Watch can't open a pull request.`);
  if (seen.code !== 0) stop(`${kept} ${seen.missing ? "GitHub's command-line tool, gh, is not installed." : `GitHub could not be asked about the project:
${lastLines(seen)}`}`);
  if (!hidden2 && g.must("log", "--format=%ae%n%ce", `${fix2.base}..HEAD`).split("\n").some((e) => !shown2(e))) stop(`${kept} It was not pushed: a commit on it shows an email address that this public project doesn't have yet.`);
  if (sensitive(fix2.finding) && !hidden2) return say2(`${kept} It was not pushed: the project is public, and a pull request would show everyone the problem before it is fixed. Merge it yourself, or use a private security advisory on GitHub.`);
  const repo = readRepo(join14(fix2.dir, fix2.prefix)), now = real(repo.locked), files = g.must("diff", "--name-only", fix2.base, "HEAD").split("\n");
  const body = prBody(fix2, note2, files, now.filter((x) => !fix2.locked.includes(x)), fix2.locked.filter((x) => !now.includes(x)));
  const draft = !fix2.auto || !t.clean || !tested(fix2) || Object.values(t.after).some((x) => x !== "passed");
  g.must("push", "origin", `refs/heads/${fix2.branch}:refs/heads/${fix2.branch}`);
  const made = go("gh", ["pr", "create", "--repo", fix2.github, "--base", fix2.baseBranch, "--head", fix2.branch, "--title", head2, "--body-file", "-", ...draft ? ["--draft"] : []], fix2.dir, body);
  const link = made.out.match(/https:\/\/github\.com\/\S+\/pull\/\d+/)?.[0];
  if (made.code !== 0 || !link) return stop(`The branch ${fix2.branch} was pushed, but the pull request could not be opened:
${lastLines(made)}`);
  fix2.pr = link;
  save(fix2);
  notePull(link, fix2.project, [fix2.finding, ...fix2.also ?? []], fix2.alone, fix2.changed ? r.change : fix2.auto ? "package" : "hand", g.must("rev-parse", "HEAD"));
  say2(`${draft ? "Draft pull request" : "Pull request"}: ${link}
Merging is up to the user. Afterwards: fix drop ${fix2.name}`);
}
function drop(fix2, go, say2) {
  const g = gitIn(go, fix2.project);
  if (existsSync8(fix2.dir)) {
    const inner = own(fix2, go);
    if (inner.must("status", "--porcelain")) stop(`It has changes that aren't committed. To throw them away, in your own terminal: git -C ${tilde(fix2.project)} worktree remove --force ${tilde(fix2.dir)}`);
    g.must("worktree", "remove", fix2.dir);
  } else g.maybe("worktree", "prune");
  const empty = g.maybe("rev-parse", `refs/heads/${fix2.branch}`) === fix2.base;
  if (empty) g.maybe("branch", "-D", fix2.branch);
  rmSync5(`${fix2.dir}-logs`, { recursive: true, force: true });
  writeJson(store(), load().filter((x) => x.name !== fix2.name));
  say2(`Removed Watch's copy.${empty ? "" : ` The branch ${fix2.branch} is still in the project.`}`);
}
async function fix(args, tools = {}) {
  const go = tools.run ?? run, say2 = tools.say ?? ((s) => console.log(s)), extra = [], rest = [];
  let only, title2, note2;
  try {
    for (let i = 0; i < args.length; i++) {
      if (!args[i].startsWith("--")) {
        rest.push(args[i]);
        continue;
      }
      const v = args[++i] ?? stop(`${args[i - 1]} needs a value.`);
      if (args[i - 1] === "--in") only = v;
      else if (args[i - 1] === "--run") extra.push(v);
      else if (args[i - 1] === "--title") title2 = v;
      else if (args[i - 1] === "--note") note2 = v;
      else stop(`Unknown option: ${args[i - 1]}`);
    }
    const [what, id] = rest;
    if ((what === "plan" || what === "start") && !id) stop(`Which finding? fix ${what} <number>`);
    switch (what) {
      case "plan":
        await plan(id, only, go, tools.fetch ?? fetch, say2);
        return 0;
      case "start":
        await start(id, only, extra, go, tools.fetch ?? fetch, say2);
        return 0;
      case "test":
        return await check(current(id), go, tools.fetch ?? fetch, say2);
      case "pr":
        pullRequest(current(id), title2, note2, go, say2);
        return 0;
      case "drop":
        drop(current(id), go, say2);
        return 0;
      case "list": {
        const open3 = load();
        say2(open3.length ? open3.map((x) => `${x.name}: ${x.pr ?? (x.tested ? "tested" : "started")}, in ${tilde(x.dir)}`).join("\n") : "No fix has been started.");
        return 0;
      }
      default:
        return stop("Use: fix plan <number>, fix start <number>, fix test, fix pr, fix drop or fix list");
    }
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    console.error(e.message);
    return 1;
  }
}

// src/auto.ts
var FROM2 = 60;
var HOURS = 36e5;
function candidates(project, findings, repos) {
  if (repos.filter((r) => basename8(r) === basename8(project)).length > 1) return [];
  const byHand = new Set(load().filter((x) => x.project === project && !x.alone).map((x) => route(x.finding).name));
  return findings.filter((f) => f.outcome === "security" && f.advisory && f.confidence !== "low" && route(f).kind === "package" && projects(f, repos).includes(project) && !byHand.has(route(f).name)).sort((a, b) => (b.rating?.score ?? 0) - (a.rating?.score ?? 0));
}
var forPerson = (project, findings, repos) => findings.filter((f) => f.outcome === "security" && f.advisory && (f.rating?.score ?? 0) >= FROM2 && route(f).kind !== "package" && projects(f, repos).includes(project)).map((f) => `${quote(f.item, 80)}: ${route(f).why}`);
var FAMILY = { next: /^(?:eslint-config-next|@next\/[\w-]+)$/ };
function relatives(root, files, r) {
  const want = r.ecosystem === "npm" ? FAMILY[r.name] : void 0;
  if (!want) return [];
  const names = /* @__PURE__ */ new Set();
  for (const f of files.filter((x) => basename8(x) === "package.json" && !isSample(x))) {
    const j = readJson(join15(root, f));
    for (const k of ["dependencies", "devDependencies"]) if (isObject(j?.[k])) {
      for (const n of Object.keys(j[k])) if (want.test(n)) names.add(n);
    }
  }
  return [...names].map((name) => ({ ...r, name }));
}
function busy(github, project, files, go) {
  const r = go("gh", ["pr", "list", "--repo", github, "--state", "open", "--json", "url,files", "--limit", "50"], project);
  let list5;
  try {
    list5 = r.code === 0 ? JSON.parse(r.out) : void 0;
  } catch {
  }
  if (!Array.isArray(list5)) return stop("Could not ask GitHub which pull requests are open.");
  return list5.filter(isObject).find((p) => Array.isArray(p.files) && p.files.some((x) => isObject(x) && files.includes(String(x.path))))?.url;
}
function unfit(project, go = run) {
  const g = gitIn(go, project);
  if (!g.maybe("rev-parse", "--show-toplevel")) return "it is not in git. If the repository is a folder inside it, watch that folder too";
  return /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)/.test(g.maybe("remote", "get-url", "origin") ?? "") ? null : "it has no origin on github.com";
}
async function one2(project, fs, byHand, go, get3, say2, now) {
  const at2 = new Date(now).toISOString(), tried = fs.map((f) => f.id), later = (why) => ({ at: at2, state: "later", say: why, tried: [] });
  let fix2;
  try {
    const place3 = origin(project, `packages-${at2.slice(0, 10)}`, go, () => {
    });
    if (!place3.github) return { at: at2, state: "failed", say: "It has no origin on github.com, so there is nowhere to open a pull request.", tried };
    if (go("gh", ["repo", "view", place3.github, "--json", "visibility"], project).code !== 0) return later("GitHub's gh tool isn't installed, isn't signed in, or can't see the project.");
    const good = [], left = [...byHand];
    for (const f of fs) {
      const g2 = await goodVersion(f, get3, 1);
      if (route(g2.finding).kind === "package" && g2.finding.available) good.push(g2.finding);
      else left.push(`${quote(f.item, 80)}: ${g2.why ?? "no small update fixes it"}`);
    }
    if (!good.some((f) => (f.rating?.score ?? 0) >= FROM2)) return later(`Nothing important can be updated yet. ${left.slice(0, 3).join(" ")}`);
    fix2 = { name: place3.name, project, dir: place3.dir, branch: place3.branch };
    saveAuto(project, { at: at2, state: "running", say: "Being prepared.", tried: loadAutos()[project]?.tried ?? [], name: place3.name, branch: place3.branch });
    place3.make();
    const root = join15(place3.dir, place3.prefix), g = gitIn(go, place3.dir), repo = readRepo(root);
    if (repo.problems.length) stop(`Could not read: ${repo.problems.join(", ")}`);
    const there = (ps = real(repo.locked)) => good.filter((f) => {
      const r = route(f);
      return ps.includes(`${r.ecosystem}:${r.name}@${r.from}`);
    }), open3 = there();
    if (!open3.some((f) => (f.rating?.score ?? 0) >= FROM2)) {
      discard(fix2, go);
      return { at: at2, state: "failed", say: `The newest ${place3.baseBranch} doesn't have these problems any more. Your folder may be behind it.`, tried };
    }
    const near = repo.files.filter((x) => open3.some((f) => {
      const r = route(f);
      return LOCKS.has(basename8(x)) && !isSample(x) && has(root, x, r) || r.ecosystem === "PyPI" && /(^|\/)requirements[\w.-]*\.txt$/.test(x);
    })), found = findChecks(root, repo.files, near), other = busy(place3.github, project, near.map((x) => place3.prefix ? `${place3.prefix}/${x}` : x), go);
    if (other) {
      discard(fix2, go);
      return later(`An open pull request changes the same package files: ${other}. Watch waits until it is merged or closed.`);
    }
    const full = { name: place3.name, finding: open3[0], project, dir: place3.dir, prefix: place3.prefix, branch: place3.branch, base: place3.base, baseBranch: place3.baseBranch, github: place3.github, auto: true, alone: true, installs: found.installs, checks: found.checks, skipped: found.skipped, before: {}, locked: real(repo.locked), scripts: installScripts(root, repo.files), started: at2 };
    full.before = runChecks(full, "before", go, () => {
    });
    tidy(full, go);
    const done = [];
    for (const f of open3) {
      const r = route(f), still = () => real(readRepo(root).locked).includes(`${r.ecosystem}:${r.name}@${r.from}`);
      const why = still() ? applyPackage(root, repo.files, r, go) : null;
      if (why) {
        left.push(`${quote(f.item, 80)}: ${why.split("\n")[0]}`);
        tidy(full, go);
        continue;
      }
      g.must("add", "-A");
      for (const x of relatives(root, repo.files, r)) {
        if (applyPackage(root, repo.files, x, go)) tidy(full, go);
        else g.must("add", "-A");
      }
      done.push({ ...f, available: nowAt(root, r) });
    }
    if (!done.some((f) => (f.rating?.score ?? 0) >= FROM2)) {
      discard(fix2, go);
      return { at: at2, state: "failed", say: `None of the important ones could be updated alone. ${left.slice(0, 3).join(" ")}`, tried };
    }
    full.finding = done[0];
    full.also = done.slice(1);
    full.now = done[0].available;
    save(full);
    await check(full, go, get3, () => {
    });
    const bad = worse(full.before, full.tested.after);
    if (bad.length) {
      discard(fix2, go);
      return { at: at2, state: "failed", say: `Worked before the updates and doesn't after: ${bad.join(", ")}. No pull request was opened. Try them one by one with /maxwatch:fix.`, tried };
    }
    pullRequest(full, void 0, left.length ? `Left out, because they need a person:

${left.slice(0, 20).map((l) => `- ${quote(l, 240)}`).join("\n")}` : void 0, go, () => {
    });
    say2(`${quote(basename8(project), 80)}: ${full.pr}`);
    return { at: at2, state: "opened", say: `Updates ${done.length} package${done.length > 1 ? "s" : ""}${left.length ? `, ${left.length} left out` : ""}. You merge it.`, tried, pr: full.pr, name: place3.name, branch: place3.branch };
  } catch (e) {
    if (fix2) try {
      discard(fix2, go);
    } catch {
    }
    return later(e instanceof Stop ? quote(e.message, 300) : `It stopped with an error: ${quote(e.message, 200)}`);
  }
}
function lock(now) {
  const at2 = join15(stateDir(), "auto.lock"), free = () => rmSync6(at2, { force: true });
  try {
    if (now - statSync5(at2).mtimeMs < 3 * HOURS && alive(readJson(at2))) return null;
    free();
  } catch {
    free();
  }
  try {
    mkdirSync7(stateDir(), { recursive: true, mode: 448 });
    writeFileSync6(at2, JSON.stringify({ pid: process.pid }), { flag: "wx", mode: 384 });
    return free;
  } catch {
    return null;
  }
}
var alive = (x) => {
  if (!isObject(x) || typeof x.pid !== "number") return false;
  try {
    process.kill(x.pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};
async function autoFix(tools = {}) {
  const cfg = loadConfig(), on = (cfg.auto ?? []).filter((p) => cfg.repos.includes(p)), go = tools.run ?? run, get3 = tools.fetch ?? fetch, say2 = tools.say ?? (() => {
  }), now = (tools.now ?? Date.now)();
  if (!on.length) return 0;
  const free = lock(now);
  if (!free) {
    say2("Another run is busy with this.");
    return 0;
  }
  let opened = 0;
  try {
    const day2 = loadDaily(), last = loadScan(), s = day2 && (!last || day2.at > last.at) ? day2 : last;
    if (!s || now - Date.parse(s.at) > 24 * HOURS) {
      say2("The last check is over a day old. Run a check first.");
      return 0;
    }
    const gap = s.findings.some((f) => f.id === "unknown:osv");
    for (const project of on) {
      const was = loadAutos()[project], name = quote(basename8(project), 80);
      if (was?.state === "running" && was.name && was.branch) discard({ name: was.name, project, dir: join15(stateDir(), "fixes", was.name), branch: was.branch }, go);
      if (was?.state === "opened" && was.pr) {
        const r2 = go("gh", ["pr", "view", was.pr, "--json", "state", "--jq", ".state"], project), state = r2.code === 0 ? (r2.out.trim().split("\n").pop() ?? "").trim() : "";
        if (state !== "MERGED" && state !== "CLOSED") {
          say2(`${name}: ${state === "OPEN" ? "the last pull request is still open" : "could not ask GitHub about the last pull request"}: ${was.pr}`);
          continue;
        }
        if (was.name && was.branch) discard({ name: was.name, project, dir: join15(stateDir(), "fixes", was.name), branch: was.branch }, go);
      }
      if (was?.state === "later" && now - Date.parse(was.at) < 12 * HOURS) {
        say2(`${name}: not now. ${was.say}`);
        continue;
      }
      const fs = candidates(project, s.findings, cfg.repos);
      if (!fs.some((f) => (f.rating?.score ?? 0) >= FROM2 && !was?.tried.includes(f.id))) {
        say2(`${name}: ${gap ? "vulnerabilities could not be looked up in the last check, so nothing is known to fix. Check again." : "nothing new to fix."}`);
        continue;
      }
      const r = await one2(project, fs, forPerson(project, s.findings, cfg.repos), go, get3, say2, now);
      saveAuto(project, { ...r, tried: [.../* @__PURE__ */ new Set([...(was?.tried ?? []).filter((id) => s.findings.some((f) => f.id === id)), ...r.tried])] });
      if (r.state === "opened") opened++;
      else say2(`${name}: ${r.say}`);
    }
    if (last) try {
      savePage(last);
    } catch {
    }
  } finally {
    free();
  }
  return opened;
}
async function auto(args, folder, change2, tools = {}) {
  const [what, at2] = args, cfg = loadConfig(), list5 = cfg.auto ?? [], say2 = tools.say ?? ((x) => console.log(x));
  if (what === "run") {
    await autoFix({ ...tools, say: say2 });
    return 0;
  }
  if (what === "on" || what === "off") {
    if (!at2) {
      console.error(`Which project? fix auto ${what} <folder>`);
      return 2;
    }
    const p = folder(at2);
    if (what === "off") {
      change2(list5.filter((x) => x !== p));
      say2(`Automatic pull requests are off for ${tilde(p)}. One that is open stays open.`);
      return 0;
    }
    if (!cfg.repos.includes(p)) {
      console.error(`Not a watched project: ${tilde(p)}. Add it first: add <folder>`);
      return 2;
    }
    const why = unfit(p, tools.run);
    if (why) {
      console.error(`Not turned on for ${tilde(p)}: ${why}.`);
      return 2;
    }
    change2([.../* @__PURE__ */ new Set([...list5, p])]);
    say2(`Automatic pull requests are on for ${tilde(p)}. After a check, Watch may install and test small package updates on this computer, and open a pull request. You merge.`);
    return 0;
  }
  if (what) {
    console.error("Use: fix auto, fix auto on <folder>, fix auto off <folder>, or fix auto run");
    return 2;
  }
  const known2 = loadAutos();
  say2(list5.length ? list5.map((p) => `${tilde(p)}: ${known2[p] ? `${known2[p].say}${known2[p].pr ? ` ${known2[p].pr}` : ""}` : "on, nothing done yet"}`).join("\n") : "Automatic pull requests are off everywhere. Turn them on for one project: /maxwatch:approve auto");
  return 0;
}

// src/approve.ts
import { spawnSync as spawnSync2 } from "node:child_process";
import { existsSync as existsSync14 } from "node:fs";
import { createInterface } from "node:readline/promises";

// src/inventory.ts
import { existsSync as existsSync9, lstatSync as lstatSync6, readdirSync as readdirSync6, realpathSync as realpathSync3 } from "node:fs";
import { join as join16, resolve as resolve2 } from "node:path";
var list2 = (dir) => {
  try {
    return readdirSync6(dir).filter((n) => !n.startsWith("."));
  } catch {
    return [];
  }
};
var OFFICIAL_OFF = /* @__PURE__ */ new Set(["knowledge-work-plugins", "first-party-plugins"]);
function inventory(repos) {
  const inv = { plugins: [], marketplaces: [], skills: [], mcp: [], hookFiles: [], problems: [], repos };
  const dir = claudeDir(), pluginDir = process.env.CLAUDE_CODE_PLUGIN_CACHE_DIR || join16(dir, "plugins");
  const read4 = (file3) => {
    try {
      const x = readJson(file3);
      return isObject(x) ? x : void 0;
    } catch {
      inv.problems.push(`${tilde(file3)} could not be read, so what it holds was not checked`);
      return void 0;
    }
  };
  const settingsFiles2 = [.../* @__PURE__ */ new Set([join16(dir, "settings.json"), ...repos.flatMap((r) => [join16(r, ".claude/settings.json"), join16(r, ".claude/settings.local.json")])])];
  const settings = settingsFiles2.map((file3) => ({ file: file3, json: read4(file3) }));
  for (const { file: file3, json } of settings) if (json && isObject(json.hooks) && Object.keys(json.hooks).length) inv.hookFiles.push({ file: file3, hooks: json.hooks });
  const installed2 = read4(join16(pluginDir, "installed_plugins.json"));
  for (const [id, entries] of Object.entries(isObject(installed2?.plugins) ? installed2.plugins : {})) {
    const at2 = id.lastIndexOf("@");
    const plugin = { id, name: id.slice(0, at2), marketplace: id.slice(at2 + 1), installs: [] };
    for (const e of [entries].flat()) if (isObject(e) && typeof e.installPath === "string") {
      plugin.installs.push({ scope: String(e.scope ?? "user"), version: String(e.version ?? "unknown"), path: e.installPath, projectPath: typeof e.projectPath === "string" ? e.projectPath : void 0 });
    }
    if (at2 > 0 && plugin.installs.length) inv.plugins.push(plugin);
  }
  const synced = join16(dir, "plugins/synced");
  const find = (d, depth) => existsSync9(join16(d, ".claude-plugin/plugin.json")) ? [d] : depth ? list2(d).flatMap((n) => find(join16(d, n), depth - 1)) : [];
  if (existsSync9(synced)) for (const path of find(synced, 3)) {
    let manifest;
    try {
      manifest = readJson(join16(path, ".claude-plugin/plugin.json"));
    } catch {
    }
    const name = String(manifest?.name ?? path.split("/").pop());
    inv.plugins.push({ id: `${name}@synced`, name, marketplace: "synced", installs: [{ scope: "user", version: String(manifest?.version ?? "unknown"), path }] });
  }
  const noUpdates = ["DISABLE_UPDATES", "DISABLE_AUTOUPDATER", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"].find((k) => process.env[k] && process.env[k] !== "0");
  const userEnv = isObject(settings[0]?.json?.env) ? settings[0].json.env : {};
  const envOff = noUpdates ?? ["DISABLE_UPDATES", "DISABLE_AUTOUPDATER", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"].find((k) => userEnv[k] && userEnv[k] !== "0");
  const forced = process.env.FORCE_AUTOUPDATE_PLUGINS ?? userEnv.FORCE_AUTOUPDATE_PLUGINS;
  for (const [name, m] of Object.entries(read4(join16(pluginDir, "known_marketplaces.json")) ?? {})) {
    if (!isObject(m) || !isObject(m.source)) continue;
    const declared = settings.map((s) => isObject(s.json?.extraKnownMarketplaces) ? s.json.extraKnownMarketplaces[name] : void 0).filter(isObject).map((x) => x.autoUpdate).find((x) => typeof x === "boolean");
    const set = declared ?? (typeof m.autoUpdate === "boolean" ? m.autoUpdate : void 0);
    const official = m.source.source === "github" && String(m.source.repo).toLowerCase().startsWith("anthropics/") && !OFFICIAL_OFF.has(name);
    const on = envOff && forced !== "1" ? false : set ?? (official || name.startsWith("claudeai-"));
    const entry = { name, source: m.source, autoUpdate: on, autoUpdateFrom: envOff && forced !== "1" ? envOff : set === void 0 ? "Claude Code's default" : "your setting", location: typeof m.installLocation === "string" ? m.installLocation : void 0 };
    inv.marketplaces.push(entry);
  }
  for (const name of list2(join16(dir, "skills"))) {
    const path = join16(dir, "skills", name);
    try {
      if (existsSync9(join16(realpathSync3(path), "SKILL.md"))) inv.skills.push({ name, path });
    } catch {
      if (lstatSync6(path).isSymbolicLink()) inv.skills.push({ name, path, broken: true });
    }
  }
  const servers2 = (source, x) => {
    if (isObject(x)) {
      for (const [name, def] of Object.entries(x)) if (isObject(def)) inv.mcp.push({ name, source, def });
    }
  };
  const main2 = read4(claudeJson());
  servers2(tilde(claudeJson()), main2?.mcpServers);
  if (isObject(main2?.projects)) {
    for (const [path, p] of Object.entries(main2.projects)) if (isObject(p) && existsSync9(path)) servers2(`${tilde(claudeJson())} for ${tilde(path)}`, p.mcpServers);
  }
  for (const r of repos) servers2(tilde(join16(r, ".mcp.json")), read4(join16(r, ".mcp.json"))?.mcpServers);
  for (const p of inv.plugins) for (const path of new Set(p.installs.map((i) => i.path))) {
    const own2 = read4(join16(path, ".mcp.json"));
    if (own2) servers2(`plugin ${p.id}`, own2.mcpServers ?? own2);
    const inline = read4(join16(path, ".claude-plugin/plugin.json"))?.mcpServers;
    if (isObject(inline)) servers2(`plugin ${p.id}`, inline);
  }
  const seen = /* @__PURE__ */ new Set();
  inv.mcp = inv.mcp.filter((m) => {
    const k = `${m.source}\0${m.name}\0${JSON.stringify(m.def)}`;
    return !seen.has(k) && seen.add(k);
  });
  return inv;
}
var appliesTo = (projectPath, cwd) => !projectPath || resolve2(cwd) === resolve2(projectPath) || resolve2(cwd).startsWith(resolve2(projectPath) + "/");

// src/sites.ts
function siteAddress(text5) {
  let u;
  try {
    u = new URL(/^[a-z]+:/i.test(text5) ? text5 : `https://${text5}`);
  } catch {
    return null;
  }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || u.username || u.password || u.port || !h.includes(".") || /^[\d.]+$|^\[|\.(?:local|localhost|internal|lan|home|test|arpa)$/.test(h)) return null;
  return `https://${h}`;
}
function missing(h, html) {
  const out = [], csp = h.get("content-security-policy") ?? "", age = Number(h.get("strict-transport-security")?.match(/max-age\s*=\s*"?(\d+)/i)?.[1] ?? 0);
  const inPage = /<meta[^>]+http-equiv\s*=\s*["']?content-security-policy/i.test(html);
  if (!age) out.push("Strict-Transport-Security (HSTS): browsers aren't told to always use the secure address");
  else if (age < 15552e3) out.push("Strict-Transport-Security (HSTS) is set for less than 180 days");
  if (!csp && !inPage) out.push(`Content-Security-Policy (CSP): ${h.get("content-security-policy-report-only") ? "it only reports, so nothing is blocked" : "nothing limits which scripts may run if someone injects one"}`);
  if (!/frame-ancestors/i.test(csp) && !/^\s*(?:deny|sameorigin)/i.test(h.get("x-frame-options") ?? "")) out.push("X-Frame-Options, or frame-ancestors in the CSP: another site can show yours inside its own page");
  if (!/nosniff/i.test(h.get("x-content-type-options") ?? "")) out.push("X-Content-Type-Options: browsers may guess a file's type");
  return out;
}
var LIMIT4 = 3 * 1024 * 1024;
async function readText(r) {
  if (!r.body) return { text: "", whole: true };
  const reader = r.body.getReader(), dec = new TextDecoder();
  let text5 = "";
  try {
    while (text5.length < LIMIT4) {
      const { done, value } = await reader.read();
      if (done) return { text: text5 + dec.decode(), whole: true };
      text5 += dec.decode(value, { stream: true });
    }
  } finally {
    reader.cancel().catch(() => {
    });
  }
  return { text: text5, whole: false };
}
async function checkSites(sites, f = fetch, more = async () => []) {
  return (await mapLimit(sites, 4, async (site) => {
    const host2 = site.replace("https://", ""), base = { check: "site", item: `website ${host2}`, checked_at: today(), action: "review" };
    const fail = (why) => [{ ...base, id: `unknown:site:${host2}`, change: `Not checked: ${why}`, outcome: "unknown" }];
    try {
      let url = `${site}/`, r;
      for (let hop = 0; hop < 6; hop++) {
        r = await f(url, { redirect: "manual", signal: AbortSignal.timeout(2e4), headers: { "user-agent": "maxwatch", accept: "text/html" } });
        const to = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
        if (!to) break;
        await r.body?.cancel();
        const next = new URL(to, url);
        if (!siteAddress(next.origin)) return fail("it sends visitors to an address Watch won't open");
        url = next.href;
        r = void 0;
      }
      if (!r) return fail("it redirects too many times");
      if (!r.ok) {
        await r.body?.cancel();
        return fail(`it answered with HTTP ${r.status}, and an error page can have other headers`);
      }
      const { text: text5, whole } = await readText(r), list5 = missing(r.headers, text5), at2 = new URL(url).hostname, rest = await more({ host: host2, url, html: text5, whole });
      if (!list5.length) return rest;
      return [...rest, {
        ...base,
        id: `site:${host2}`,
        outcome: "notice",
        change: `${list5.length} browser protection${list5.length > 1 ? "s are" : " is"} missing${at2 === host2 ? "" : ` on ${at2}, where it sends visitors`}`,
        entries: list5,
        source_url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers",
        next: "These limit the damage of another mistake; a missing one is not a break-in by itself. Set them where the site is hosted. Try a CSP in report-only mode first, because a strict one can stop parts of the site from working."
      }];
    } catch (e) {
      return fail(e.name === "TimeoutError" ? "timed out" : "could not connect");
    }
  })).flat();
}

// src/pages.ts
var PAGES2 = 20;
var TAG = String.raw`((?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^"'>])*)(?:>|$)`;
var PARTS = new RegExp(String.raw`<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<(style|textarea|title)\b${TAG}[\s\S]*?(?:</\1|$)|<script(?=[\s/>])${TAG}([\s\S]*?)(?:</script|$)`, "gi");
var plain5 = (s) => s.replace(/&#(?:x([\da-f]{1,6})|(\d{1,7}));?/gi, (_, h, d) => {
  const n = h ? parseInt(h, 16) : Number(d);
  return n <= 1114111 ? String.fromCodePoint(n) : "";
}).replace(/&colon;/gi, ":").replace(/&sol;/gi, "/").replace(/&period;/gi, ".").replace(/&amp;/gi, "&").trim();
function attr(tag2, name) {
  const m = tag2.match(new RegExp(String.raw`(?:^|[\s"'/])${name}\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))`, "i"));
  return m ? plain5(m[1] ?? m[2] ?? m[3]) : void 0;
}
var at = (url, base) => {
  try {
    return new URL(url, base);
  } catch {
    return null;
  }
};
var SHARED = [
  [/(?:^|\.)jsdelivr\.net$/, (p) => p[0] === "npm" ? p[1]?.startsWith("@") ? 3 : 2 : p[0] === "gh" ? 3 : p[0] === "ghost" ? 2 : p.length],
  [/^(?:cdnjs\.cloudflare\.com|firebasestorage\.googleapis\.com)$/, () => 3],
  [/^(?:unpkg\.com|esm\.sh|esm\.run|cdn\.skypack\.dev)$/, (p) => p[0]?.startsWith("@") ? 2 : 1],
  [/^(?:raw\.githubusercontent\.com|(?:raw|rawcdn)\.githack\.com|gitlab\.com|bitbucket\.org)$/, () => 2],
  [/^(?:storage\.googleapis\.com|s3[\w.-]*\.amazonaws\.com|gist\.githubusercontent\.com)$/, () => 1]
];
function place(u) {
  const parts3 = u.pathname.split("/").filter(Boolean), n = SHARED.find(([host2]) => host2.test(u.hostname))?.[1](parts3) ?? 0;
  return [u.host, ...parts3.slice(0, n).map((p) => p.startsWith("@") ? "@" + p.slice(1).split("@")[0] : p.split("@")[0])].join("/");
}
var STRINGS = /"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'|`(?:[^`\\]|\\[\s\S])*`/g;
var UNPACKS = /\beval\s*\(|\bnew\s+Function\s*\(|\batob\s*\(|\bfromCharCode\b|\bunescape\s*\(/;
var hidden = (code) => `code that unpacks itself (${sha(code).slice(0, 8)})`;
function codeFrom(html, page2, own2) {
  const out = /* @__PURE__ */ new Set(), base = at(attr(html.match(new RegExp(`<base(?=[\\s/])${TAG}`, "i"))?.[1] ?? "", "href") ?? "", page2)?.href ?? page2;
  const add2 = (url) => {
    const u = at(url, base);
    if (u?.protocol === "data:") out.add(hidden(u.href));
    if (!u || !/^https?:$/.test(u.protocol) || own2.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`))) return;
    out.add(place(u));
  };
  for (const m of html.matchAll(PARTS)) {
    if (m[3] === void 0) continue;
    const src = attr(m[3], "src") ?? attr(m[3], "(?:xlink:)?href"), type = attr(m[3], "type") ?? "";
    const tags = (text5) => {
      for (const x of text5.matchAll(/\bGTM-[A-Z0-9]{4,}\b/g)) out.add(`Google Tag Manager ${x[0]}`);
    };
    if (src) {
      add2(src);
      tags(src);
      continue;
    }
    if (type && !/javascript|ecmascript|module|importmap/i.test(type)) continue;
    const code = m[4] ?? "", clear = code.replace(/\\(?:x([\da-f]{2})|u([\da-f]{4}))/gi, (_, x, u) => String.fromCharCode(parseInt(x ?? u, 16))).replace(/\\+\//g, "/");
    tags(clear);
    for (const x of clear.matchAll(/["'`]((?:https?:)?\/\/[^"'`\s\\<>]+)/gi)) {
      const before = clear.slice(Math.max(0, x.index - 40), x.index), path = at(x[1], base)?.pathname ?? "";
      if (/importmap/i.test(type) || /\.m?js$/i.test(path) || /(?:\.src\s*=|["']src["']\s*,|\bimport\s*\(?|\bfrom|\bimportScripts\s*\(|\bgetScript\s*\()\s*$/.test(before)) add2(x[1]);
    }
    const shape = code.replace(STRINGS, '""').replace(/\d+/g, "0");
    if (UNPACKS.test(shape)) out.add(hidden(shape));
  }
  return [...out].sort();
}
var SKIP3 = /\.(?!html?$|php$|aspx?$)[a-z0-9]{2,5}$|(?:log|sign)-?(?:out|off)|unsubscribe|delete|\/(?:api|admin|wp-admin|wp-json|cdn-cgi|cart|checkout)(?:\/|$)/i;
function choose(home2, linked, mapped, max = PAGES2 - 1) {
  const seen = /* @__PURE__ */ new Set([new URL(home2).pathname.replace(/\/$/, "")]), clean = (list5) => list5.flatMap((x) => {
    const u = at(plain5(x), home2);
    if (!u || u.origin !== new URL(home2).origin || SKIP3.test(u.pathname) || seen.has(u.pathname.replace(/\/$/, ""))) return [];
    seen.add(u.pathname.replace(/\/$/, ""));
    return [u.origin + u.pathname];
  });
  const a = clean(linked), b = clean(mapped), first = a.slice(0, Math.max(Math.ceil(max / 2), max - b.length)), room = max - first.length;
  return [...first, ...b.length <= room ? b : Array.from({ length: room }, (_, i) => b[Math.floor(i * b.length / room)])];
}
async function open2(url, f) {
  try {
    let to = url;
    for (let hop = 0; hop < 4; hop++) {
      const r = await f(to, { redirect: "manual", signal: AbortSignal.timeout(2e4), headers: { "user-agent": "maxwatch", accept: "text/html,application/xml" } });
      const next = r.status >= 300 && r.status < 400 ? at(r.headers.get("location") ?? "", to) : null;
      if (next) {
        await r.body?.cancel();
        if (next.origin !== new URL(url).origin) return { url, gone: true };
        to = next.href;
        continue;
      }
      if (r.status === 404 || r.status === 410) {
        await r.body?.cancel();
        return { url, gone: true };
      }
      if (!r.ok) {
        await r.body?.cancel();
        return { url, failed: true };
      }
      const { text: text5, whole } = await readText(r);
      return whole ? { url, html: text5 } : { url, failed: true };
    }
  } catch {
  }
  return { url, failed: true };
}
async function sitemap(origin2, f) {
  const locs = (p) => "html" in p ? [...p.html.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/gi)].map((m) => plain5(m[1])) : [];
  const top = await open2(`${origin2}/sitemap.xml`, f), list5 = locs(top);
  if (!("html" in top) || !/<sitemapindex/i.test(top.html)) return list5;
  const children = list5.filter((x) => at(x, origin2)?.origin === origin2).sort((a, b) => Number(/post|page|blog/i.test(b)) - Number(/post|page|blog/i.test(a))).slice(0, 4);
  return (await mapLimit(children, 2, async (x) => locs(await open2(x, f)))).flat();
}
var scriptsKey = (host2) => `scripts:${host2}`;
function allow(host2, places3, by) {
  const base = loadBaseline() ?? {}, was = base[scriptsKey(host2)], files = { ...was?.files, ...Object.fromEntries(places3.map((p) => [p, "loads code"])) };
  base[scriptsKey(host2)] = { hash: sha(Object.keys(files).sort().join("\n")), label: `website ${host2}`, powers: [], files, approved_at: (/* @__PURE__ */ new Date()).toISOString(), approved_by: by };
  saveBaseline(base);
}
async function readPages({ url, html, whole }, f = fetch) {
  const linked = [...html.matchAll(new RegExp(`<a(?=[\\s/])${TAG}`, "gi"))].flatMap((m) => attr(m[1], "href") ?? []);
  return [whole ? { url, html } : { url, failed: true }, ...await mapLimit(choose(url, linked, await sitemap(new URL(url).origin, f)), 3, (p) => open2(p, f))];
}
function ownScripts(html, page2) {
  const base = at(attr(html.match(new RegExp(`<base(?=[\\s/])${TAG}`, "i"))?.[1] ?? "", "href") ?? "", page2)?.href ?? page2, out = /* @__PURE__ */ new Set();
  const add2 = (src) => {
    const u = src ? at(src, base) : null;
    if (u && u.origin === new URL(page2).origin) {
      u.hash = "";
      out.add(u.href);
    }
  };
  for (const m of html.matchAll(PARTS)) if (m[3] !== void 0) add2(attr(m[3], "src"));
  for (const m of html.matchAll(new RegExp(`<link(?=[\\s/])${TAG}`, "gi"))) if (/modulepreload/i.test(attr(m[1], "rel") ?? "") || /^script$/i.test(attr(m[1], "as") ?? "")) add2(attr(m[1], "href"));
  return [...out];
}
async function checkScripts(home2, f = fetch, read4) {
  const { host: host2, url } = home2, pages = read4 ?? await readPages(home2, f), common = { check: "site", item: `website ${host2}`, checked_at: today(), action: "review" };
  const own2 = [.../* @__PURE__ */ new Set([host2, new URL(url).hostname])].map((h) => h.replace(/^www\./, ""));
  const failed = pages.filter((p) => "failed" in p).length, done = pages.filter((p) => "html" in p).length, found = /* @__PURE__ */ new Map(), out = [];
  for (const p of pages) if ("html" in p) for (const x of codeFrom(p.html, p.url, own2)) found.set(x, [...found.get(x) ?? [], new URL(p.url).pathname]);
  if (failed) out.push({ ...common, id: `unknown:scripts:${host2}`, outcome: "unknown", change: `Not checked for unknown scripts: ${failed} of ${failed + done} pages could not be read` });
  const all2 = loadBaseline();
  if (!all2) return out;
  if (!all2[scriptsKey(host2)]) {
    if (failed > done) return out;
    allow(host2, [...found.keys()], "first run");
  }
  const base = loadBaseline()[scriptsKey(host2)], known2 = Object.keys(base.files ?? {}), fresh = [...found.keys()].filter((x) => !known2.includes(x));
  const where = (x) => {
    const on = found.get(x) ?? [];
    return on.length ? `${x}, on ${on[0]}${on.length > 1 ? ` and ${on.length - 1} more of the pages read` : ""}` : x;
  };
  const list5 = (xs) => ({ scripts: xs, baselineKeys: [scriptsKey(host2)], new_powers: xs.map((x) => ({ type: "script", detail: where(x) })) });
  if (fresh.length) out.push({
    ...common,
    id: `scripts:${host2}`,
    outcome: "security",
    ...list5(fresh),
    change: `Its pages load code from ${fresh.length > 1 ? `${fresh.length} places` : "a place"} they didn't use before`,
    next: "If you added it, such as a new analytics tool, accept it. If you don't know it, treat it as a break-in: don't open the address, take the code out, and find out how it got in. Change the passwords and keys of the site too."
  });
  if (base.approved_by === "first run" && known2.length) out.push({
    ...common,
    id: `scripts-start:${host2}`,
    outcome: "notice",
    ...list5(known2),
    change: `Its pages already load code from ${known2.length > 1 ? `${known2.length} places` : "one place"}. This is the starting point, and Watch can't tell whether it is safe`,
    next: "Look for one you don't know. If you know them all, accept this and it won't be shown again."
  });
  return out;
}

// src/remote.ts
var toolKey = (m) => `tools:${m.source}:${m.name}`;
async function toolSnapshots(inv, only, list5 = listTools) {
  const items = [], signin = [], findings = [];
  await mapLimit(inv.mcp.filter((m) => typeof m.def.url === "string" && (!only || only.has(toolKey(m)))), 6, async (m) => {
    const url = String(m.def.url), fail = (why) => void findings.push({ id: `unknown:${toolKey(m)}`, check: "tooling", item: `tools of MCP server ${m.name} (${m.source})`, change: `Not checked: ${why}`, outcome: "unknown", action: "review", checked_at: today() });
    if (isObject(m.def.headers) && Object.keys(m.def.headers).length || m.def.headersHelper || m.def.oauth) return void signin.push(m.name);
    if (m.def.type === "sse") return;
    if (!url.trim()) return fail("its address is empty, so it isn't set up");
    if (/[$][{(]/.test(url)) return fail("its address has a variable in it");
    if (!/^https:\/\//.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url)) return fail("its address is not secure (https)");
    const r = await list5(url);
    if (r.ok) items.push({ key: toolKey(m), label: `tools of MCP server ${m.name} (${m.source})`, hash: sha(url + r.hash), powers: [], files: r.tools });
    else if (r.why === "signin") signin.push(m.name);
    else fail(r.error);
  });
  return { items, signin: [...new Set(signin)].sort(), findings };
}

// src/report.ts
import { existsSync as existsSync11 } from "node:fs";

// src/first.ts
import { existsSync as existsSync10, readdirSync as readdirSync7, realpathSync as realpathSync4, statSync as statSync6 } from "node:fs";
import { homedir as homedir7, tmpdir } from "node:os";
import { dirname as dirname5, isAbsolute as isAbsolute2, join as join17, sep as sep4 } from "node:path";
var real2 = (p) => {
  try {
    return realpathSync4(p);
  } catch {
    return void 0;
  }
};
var under = (p, dir) => p === dir || p.startsWith(dir.endsWith(sep4) ? dir : dir + sep4);
var SIGNS = ["package.json", "pyproject.toml", "requirements.txt", "deno.json", "Cargo.toml", "go.mod", "Gemfile", "composer.json", "index.html"];
function projectOf(folder) {
  const home2 = real2(homedir7()) ?? homedir7();
  for (let d = folder; !under(home2, d) && dirname5(d) !== d; d = dirname5(d)) if (existsSync10(join17(d, ".git"))) {
    try {
      return statSync6(join17(d, ".git")).isDirectory() ? d : void 0;
    } catch {
      return void 0;
    }
  }
  return !under(home2, folder) && SIGNS.some((s) => existsSync10(join17(folder, s))) ? folder : void 0;
}
function inside2(folder) {
  if (projectOf(folder) || under(real2(homedir7()) ?? homedir7(), folder)) return [];
  const changed2 = (p) => Math.max(...["index", "HEAD"].map((n) => {
    try {
      return statSync6(join17(p, ".git", n)).mtimeMs;
    } catch {
      return 0;
    }
  }));
  try {
    return readdirSync7(folder, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => join17(folder, e.name)).filter((p) => existsSync10(join17(p, ".git")) && projectOf(p) === p).map((p) => [p, changed2(p)]).sort((a, b) => b[1] - a[1]).map(([p]) => p);
  } catch {
    return [];
  }
}
var FEW = 3;
function lastChat(folder) {
  const dir = join17(claudeDir(), "projects", folder.replace(/[^A-Za-z0-9]/g, "-"));
  try {
    return Math.max(0, ...readdirSync7(dir).filter((n) => n.endsWith(".jsonl")).map((n) => statSync6(join17(dir, n)).mtimeMs));
  } catch {
    return 0;
  }
}
function suggest(cwd, most = 4) {
  const cfg = loadConfig(), home2 = real2(homedir7()) ?? homedir7(), temp = ["/tmp", tmpdir(), claudeDir(), stateDir()].flatMap((d) => [d, real2(d) ?? d]).filter((d) => !under(home2, d));
  const fits = (p) => !temp.some((d) => under(p, d)) && !cfg.repos.some((r) => under(p, r)) && !cfg.exclude.some((x) => under(p, x)) && quote(p, 1e3) === p;
  let known2 = [], blind2 = false;
  try {
    const all2 = readJson(claudeJson())?.projects;
    if (isObject(all2)) known2 = Object.keys(all2);
    else blind2 = true;
  } catch {
    blind2 = true;
  }
  const when2 = /* @__PURE__ */ new Map(), crowds = /* @__PURE__ */ new Set();
  for (const k of known2) {
    const at2 = isAbsolute2(k) ? real2(k) : void 0;
    if (!at2 || temp.some((d) => under(at2, d))) continue;
    const own2 = projectOf(at2), all2 = (own2 ? [own2] : inside2(at2)).filter(fits);
    if (all2.length > FEW) crowds.add(at2);
    else for (const p of all2) when2.set(p, Math.max(when2.get(p) ?? 0, lastChat(k)));
  }
  const now = real2(cwd), mine = now && projectOf(now), held = now && !mine && !temp.some((d) => under(now, d)) ? inside2(now).filter(fits) : [];
  const here = mine && fits(mine) ? mine : held.length === 1 ? held[0] : void 0, first = here ? [here] : held.length <= FEW ? held : [];
  for (const p of first) when2.delete(p);
  return { folders: [...first, ...[...when2].sort((a, b) => b[1] - a[1]).map(([p]) => p)].slice(0, most), here, blind: blind2, crowded: crowds.size };
}
function suggestText(s) {
  const more = s.crowded ? [`Claude Code was also used in ${s.crowded} folder${s.crowded > 1 ? "s that each hold" : " that holds"} many projects, so the list may be incomplete. Tell the user they can type another folder.`] : [];
  if (!s.folders.length) return ["No projects to suggest. Ask the user for a folder.", ...more].join("\n");
  return [`Projects to suggest, the current one first, then the most recently used:`, ...s.folders.map((f) => `- ${tilde(f)}${f === s.here ? " (current project)" : ""}`), ...s.blind ? ["Claude Code's own list of projects could not be read, so there may be more. The user can name them."] : [], ...more].join("\n");
}
var OFFERS = 3;
var note = () => join17(stateDir(), "first.json");
function offer() {
  let made = 0;
  try {
    const n = readJson(note())?.offers;
    made = typeof n === "number" ? n : 0;
  } catch {
  }
  if (made >= OFFERS) return null;
  writeJson(note(), { offers: made + 1 });
  return `The user installed the MaxWatch plugin and it has not run its first check yet. In your first reply, do what the user asked first. Then end with one short offer, in the user's language: MaxWatch is installed, and you can run its first check now. It only looks and changes nothing, and the makers of MaxWatch receive nothing. If they say yes, use the maxwatch:check skill. Don't start it without a yes, and don't offer it again in this conversation.`;
}
var gaps = (s) => s.findings.filter((f) => f.outcome === "unknown");
var kind = (f) => f.advisory || f.id.startsWith("security:") ? "package" : /^(?:secret|env|front):/.test(f.id) ? "key" : f.id.split(":")[0];
var place2 = (f) => f.id.match(/^(?:secret|env|front|login|route|workflow|database|cross|html|record):([^:]+):/)?.[1] ?? f.scopes?.[0] ?? "";
var guess = (f) => f.id.startsWith("secret:") && f.confidence === "low" && f.matches?.[0]?.kind === "test";
function gapLines(open3) {
  const by = /* @__PURE__ */ new Map();
  for (const f of open3) by.set(f.change, [...by.get(f.change) ?? [], f]);
  const all2 = [...by].map(([why, fs]) => {
    const names = [...new Set(fs.map((f) => quote(f.item, 80)))];
    return `${names.slice(0, 2).join(", ")}${names.length > 2 ? ` and ${names.length - 2} more` : ""}: ${quote(why, 160)}`;
  });
  return `${all2.slice(0, 5).join("; ")}${all2.length > 5 ? "; and more below" : ""}`;
}
function firstFew(s) {
  const out = /* @__PURE__ */ new Map();
  const rated = s.findings.map((f, i) => ({ f, n: i + 1 })).filter(({ f }) => f.rating && !["unknown", "ignore"].includes(f.outcome) && !guess(f) && bandOf(f.rating.score).band !== "low");
  for (const { f, n } of rated.sort((a, b) => b.f.rating.score - a.f.rating.score || a.n - b.n)) {
    const key3 = `${kind(f)}|${place2(f)}`, had = out.get(key3);
    if (had) had.more.push(n);
    else out.set(key3, { f, n, more: [] });
  }
  return [...out.values()].slice(0, 3);
}
function firstResult(s, watched2 = loadConfig().repos.length) {
  const few = firstFew(s), open3 = gaps(s), out = ["## First result", ""];
  if (!watched2) out.push("No project is watched yet, so this covers only the Claude setup and command-line tools.", "");
  if (few.length) for (const [i, x] of few.entries()) out.push(`${i + 1}. Finding ${x.n}, ${bandOf(x.f.rating.score).title}: ${quote(x.f.item, 140)}: ${quote(x.f.change, 300)}${x.more.length ? ` (same kind here: finding${x.more.length > 1 ? "s" : ""} ${x.more.join(", ")})` : ""}`);
  else out.push(open3.length ? "Nothing urgent in what could be checked. Some things could not be checked, so this doesn't mean all is well." : `Nothing urgent found${watched2 ? "" : " there"}.`);
  const small = s.findings.map((f, i) => ({ f, n: i + 1 })).filter(({ f }) => f.rating && bandOf(f.rating.score).band !== "low" && ["package", "change"].includes(route(f).kind)).sort((a, b) => b.f.rating.score - a.f.rating.score || a.n - b.n), fix2 = small.find(({ f }) => who(f) === "watch"), stuck = fix2 ? void 0 : small.find(({ f }) => noStart(f));
  if (fix2) out.push("", `First fix to offer: finding ${fix2.n}, ${quote(fix2.f.item, 140)}. The user types: /maxwatch:fix ${fix2.n}`);
  if (stuck) out.push("", `No fix to offer for finding ${stuck.n}: ${noStart(stuck.f)}.`);
  const updates = s.findings.filter((f) => f.outcome === "update").length, shown2 = new Set(few.flatMap((x) => [x.n, ...x.more])), rest = s.findings.filter((f, i) => !["update", "unknown", "ignore"].includes(f.outcome) && !shown2.has(i + 1)).length;
  if (updates || rest) out.push("", [updates ? `Ordinary updates: ${updates}.` : "", rest ? `Other findings: ${rest}.` : ""].filter(Boolean).join(" "));
  if (open3.length) out.push("", `Could not be checked: ${open3.length}. ${gapLines(open3)}`);
  if (existsSync10(pagePath())) out.push("", `The whole report as a page: ${tilde(pagePath())}`);
  return [...out, ""];
}

// src/report.ts
var TITLES = {
  security: "Security",
  changed: "Changed since you last accepted it",
  deadline: "Has a deadline",
  affects: "May affect your code",
  broken: "Broken or abandoned",
  update: "Updates",
  notice: "Worth knowing",
  wait: "Too new, waiting",
  unknown: "Could not check",
  ignore: "Ignored"
};
var POWER = { hook: "runs by itself", permission: "pre-approved tool", mcp: "MCP server", network: "contacts", script: "script" };
var DOES = { download: "downloads and runs", hidden: "hides what it runs:", secret: "names or reads", startup: "names", unread: "has", run: "starts", eval: "runs", write: "", connect: "connects" };
var says = (d) => `${`${DOES[d.kind]} ${quote(d.detail, 100)}`.trim()} (${quote(d.file, 100)}${d.line ? `:${d.line}` : ""})`;
function brief(f, n) {
  const ps = f.new_powers ?? [], more = ps.length - 2;
  const risky = f.new_behaviour?.filter((d) => d.strong) ?? [];
  return `${n}. ${quote(f.item, 100)}${f.installed && f.available ? ` ${quote(f.installed, 30)} \u2192 ${quote(f.available, 30)}` : ""}${ps.length ? `: ${ps.slice(0, 2).map((p) => `${f.check === "site" ? "loads" : POWER[p.type]} \u201C${quote(p.detail, 80)}\u201D`).join("; ")}${more > 0 ? `; and ${more} more` : ""}` : ""}${risky.length ? `${ps.length ? "; " : ": "}${risky.slice(0, 2).map(says).join("; ")}${risky.length > 2 ? `; and ${risky.length - 2} more to look at` : ""}` : ""}`;
}
function describe(f, n, long = false) {
  const lines = [`${n}. **${quote(f.item, 140)}**: ${quote(f.change, 400)}`], add2 = (s) => lines.push(`   - ${s}`), cap = long ? 40 : 6;
  if (f.rating) add2(`Score: ${f.rating.score} of 100, ${bandOf(f.rating.score).title.toLowerCase()} (${f.rating.why.map((w) => quote(w, 100)).join("; ")})`);
  if (f.installed && f.available) add2(`${quote(f.installed, 60)} \u2192 ${quote(f.available, 60)}${f.released_at ? `, released ${f.released_at}` : ""}`);
  else if (f.released_at) add2(`Dated ${f.released_at}`);
  if (f.new_powers?.length) {
    const ps = [...f.new_powers].sort((a, b) => ["hook", "mcp", "permission", "network", "script"].indexOf(a.type) - ["hook", "mcp", "permission", "network", "script"].indexOf(b.type));
    add2(`${f.check === "site" ? "Loads code from" : "New powers"} (${ps.length}): ${ps.slice(0, cap).map((p) => `${f.check === "site" ? "" : `${POWER[p.type]} `}\u201C${quote(p.detail, long ? 200 : 90)}\u201D`).join("; ")}${ps.length > cap ? `; and ${ps.length - cap} more` : ""}`);
  } else if (f.plugin) add2("No new hooks, permissions, MCP servers, scripts or addresses found");
  if (f.new_behaviour?.length) {
    const strong = f.new_behaviour.filter((d) => d.strong), rest = f.new_behaviour.filter((d) => !d.strong), lead = f.behaviour_whole ? "in the changed files" : "new in the scripts";
    if (strong.length) add2(`Look at this first, ${lead} (${strong.length}): ${strong.slice(0, cap).map(says).join("; ")}${strong.length > cap ? `; and ${strong.length - cap} more` : ""}`);
    if (rest.length) add2(`${strong.length ? "Also" : `What is`} ${lead} (${rest.length}): ${rest.slice(0, cap).map(says).join("; ")}${rest.length > cap ? `; and ${rest.length - cap} more` : ""}`);
  }
  if (f.changed_files?.length) add2(`${f.id.startsWith("changed:tools:") ? "Tools" : "Files"} changed (${f.changed_files.length}): ${f.changed_files.slice(0, cap).map((x) => quote(x, 100)).join(", ")}${f.changed_files.length > cap ? ", \u2026" : ""}`);
  if (f.packages?.length) add2(`${f.packages.slice(0, long ? 200 : 8).map((x) => quote(x, 80)).join(", ")}${!long && f.packages.length > 8 ? `, and ${f.packages.length - 8} more (all of them: list --json)` : ""}`);
  if (f.entries?.length) {
    const n2 = long ? 60 : 4;
    f.entries.slice(0, n2).forEach((e) => add2(quote(e, 200)));
    if (f.entries.length > n2) add2(`and ${f.entries.length - n2} more (all of them: list --json)`);
  }
  if (f.matches?.length) {
    const ms = [...f.matches].sort((a, b) => ["live", "config", "doc", "test"].indexOf(a.kind) - ["live", "config", "doc", "test"].indexOf(b.kind));
    add2(`Found in: ${ms.slice(0, cap).map((m) => `${quote(m.repo, 60)}/${quote(m.file, 160)}:${m.line} (${m.kind})`).join(", ")}${ms.length > cap ? `, and ${ms.length - cap} more` : ""}`);
  }
  if (f.scopes?.length && !f.item.includes(f.scopes[0])) add2(`Where: ${f.scopes.slice(0, 8).map((x) => quote(x, 100)).join(", ")}`);
  if (f.next) add2(quote(f.next, 400));
  if (f.confidence === "low") add2("Less certain: check it before acting");
  if (f.source_url) add2(`Source: ${f.source_url}`);
  return lines.join("\n");
}
function digest(s) {
  const out = [`# MaxWatch, ${s.at.slice(0, 10)}`, ""];
  if (s.firstRun) out.push("This is the first check. What you have installed now was recorded as the starting point. MaxWatch has not judged whether it is safe.", "", ...firstResult(s));
  const real3 = s.findings.filter((f) => f.outcome !== "unknown").length, unknown3 = s.findings.length - real3;
  out.push(real3 ? `${real3} finding${real3 > 1 ? "s" : ""}${unknown3 ? `, and ${unknown3} thing${unknown3 > 1 ? "s" : ""} that could not be checked` : ""}.` : unknown3 ? `Nothing found, but ${unknown3} thing${unknown3 > 1 ? "s" : ""} could not be checked.` : "Nothing found.", "");
  out.push(...summary(s, existsSync11(pagePath()) ? pagePath() : void 0));
  const autos = autoNow();
  if (autos.length) out.push("## Automatic pull requests", "", ...autos.map(([p, a]) => `- ${quote(p, 80)}, ${a.at.slice(0, 10)}: ${quote(a.say, 400)}${a.pr && /^https:\/\/github\.com\/[\w./-]+$/.test(a.pr) ? ` ${a.pr}` : ""}`), "");
  let last;
  s.findings.forEach((f, i) => {
    if (f.outcome !== last) {
      out.push(`## ${TITLES[f.outcome]}`, "");
      last = f.outcome;
    }
    out.push(describe(f, i + 1), "");
  });
  if (s.left?.length) out.push("## Left out, because a person said it is no problem", "", "These aren't in any number. Each comes back if something about it changes.", "", ...s.left.map((l) => `- ${sayLeft(l)}`), "");
  if (s.sources?.length) out.push("## Where your projects were read", "", ...s.sources.map((x) => `- ${quote(x.project, 80)}: ${quote(x.say, 600)}`), "");
  out.push("## Notes", "", ...s.notes.map((n) => `- ${n}`));
  if (s.ignored) out.push(`- ${s.ignored} hidden: for some days by you, found only in tests, or models retiring more than a year from now.`);
  return out.join("\n") + "\n";
}

// src/scan.ts
import { execFileSync as execFileSync5 } from "node:child_process";
import { existsSync as existsSync13 } from "node:fs";
import { basename as basename10 } from "node:path";

// src/clis.ts
import { execFile as execFile3 } from "node:child_process";
import { homedir as homedir8 } from "node:os";
var CLIS = {
  claude: "npm:@anthropic-ai/claude-code",
  codex: "npm:@openai/codex",
  gemini: "npm:@google/gemini-cli",
  gh: "github:cli/cli",
  supabase: "npm:supabase",
  vercel: "npm:vercel",
  netlify: "npm:netlify-cli",
  wrangler: "npm:wrangler",
  firebase: "npm:firebase-tools",
  stripe: "github:stripe/stripe-cli",
  npm: "npm:npm",
  pnpm: "npm:pnpm",
  bun: "npm:bun",
  uv: "pypi:uv"
};
var TOOL_SOURCE = /^(npm:(@[\w.~-]+\/)?[\w.~-]+|pypi:[\w.-]+|github:[\w.-]+\/[\w.-]+)$/;
var run2 = (cmd) => new Promise((done) => execFile3(
  cmd,
  ["--version"],
  { cwd: homedir8(), timeout: 15e3, encoding: "utf8", windowsHide: true, env: { ...process.env, DO_NOT_TRACK: "1", NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1", CI: "1" } },
  (e, out, err) => done({ found: e?.code !== "ENOENT", out: `${out}
${err}` })
));
var three2 = (v) => v && /^\d+\.\d+$/.test(v) ? `${v}.0` : v;
async function githubInfo(repo, f = fetch) {
  const r = await getText(`https://github.com/${repo}/releases.atom`, f);
  if (!r.ok) return r;
  const versions = [...r.value.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].flatMap(([, x]) => {
    const version = x.match(/\/releases\/tag\/(?:[^"]*?[@/-])?v?(\d+\.\d+[^"&<]*)"/)?.[1], date = x.match(/<updated>([^<]+)<\/updated>/)?.[1];
    return version ? [{ version: three2(version), date }] : [];
  });
  return versions.length ? { ok: true, value: { versions, url: `https://github.com/${repo}/releases` } } : { ok: false, error: "its release list could not be read" };
}
async function checkClis(cfg, f = fetch, exec = run2) {
  const findings = [], checked = [];
  const base = (name) => ({ check: "tooling", item: `command-line tool ${name}`, checked_at: today() });
  await mapLimit(Object.entries({ ...CLIS, ...cfg.tools }), 6, async ([name, source]) => {
    if (!/^[\w][\w.-]*$/.test(name) || !TOOL_SOURCE.test(source)) return;
    const r = await exec(name);
    if (!r.found) {
      if (name in cfg.tools) findings.push({ ...base(name), id: `unknown:cli:${name}`, change: "Not checked: it is not installed, or not on your PATH", outcome: "unknown", action: "review" });
      return;
    }
    checked.push(name);
    const version = r.out.match(/(?:^|[^\w.])v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/)?.[1] ?? three2(r.out.match(/(?:^|[^\w.])v?(\d+\.\d+)(?![\w.])/)?.[1]);
    const unknown3 = (why) => void findings.push({ ...base(name), id: `unknown:cli:${name}`, change: `Not checked: ${why}`, outcome: "unknown", action: "review", installed: version });
    if (!version) return unknown3("it did not say its version");
    const [kind2, where] = [source.slice(0, source.indexOf(":")), source.slice(source.indexOf(":") + 1)];
    const info = await (kind2 === "npm" ? npmInfo(where, f) : kind2 === "pypi" ? pypiInfo(where, f) : githubInfo(where, f));
    if (!info.ok) return unknown3(info.error);
    const { settled } = pickVersions(info.value, cfg.waitDays), mine = info.value.versions.find((v) => v.version === version);
    if (mine?.deprecated) return void findings.push({ ...base(name), id: `deprecated:cli:${name}`, change: `This version is deprecated: ${quote(mine.deprecated, 160)}`, outcome: "broken", action: "update", installed: version, available: settled, source_url: info.value.url });
    if (!settled || (compare(version, settled) ?? 0) >= 0) return;
    findings.push({
      ...base(name),
      id: `update:cli:${name}`,
      change: isMajor(version, settled) ? "A new major version is available" : "A newer version is available",
      outcome: "update",
      action: "update",
      installed: version,
      available: settled,
      confidence: "high",
      released_at: info.value.versions.find((v) => v.version === settled)?.date?.slice(0, 10),
      source_url: info.value.url,
      next: name === "claude" ? "Update it with: claude update" : "Update it the way you installed it, for example with Homebrew or npm."
    });
  });
  const node = await exec("node"), major = node.out.match(/v(\d+)\./)?.[1];
  if (node.found && major) {
    checked.push("node");
    const r = await getJson("https://raw.githubusercontent.com/nodejs/Release/main/schedule.json", {}, f), end = r.ok ? r.value[`v${major}`]?.end : void 0;
    const item2 = { ...base("node"), installed: node.out.match(/v(\d+\.\d+\.\d+)/)?.[1], source_url: "https://github.com/nodejs/Release" };
    if (!r.ok || !end) findings.push({ ...item2, id: "unknown:cli:node", change: `Not checked: ${r.ok ? "its support dates are not listed" : r.error}`, outcome: "unknown", action: "review" });
    else if (daysSince(end) > -90) findings.push({ ...item2, id: "eol:cli:node", change: `Node ${major} ${daysSince(end) > 0 ? "stopped" : "stops"} getting security fixes on ${end}`, outcome: "deadline", action: "update", deadline: end, next: "Move to a supported version, and check your projects run on it." });
  }
  return { findings, checked: checked.sort() };
}

// src/cloud.ts
import { execFile as execFile4 } from "node:child_process";
import { homedir as homedir9 } from "node:os";
var ask = (cmd, args) => new Promise((done) => execFile4(
  cmd,
  args,
  { cwd: homedir9(), timeout: 9e4, maxBuffer: 32 << 20, encoding: "utf8", windowsHide: true, env: { ...process.env, DO_NOT_TRACK: "1", SUPABASE_TELEMETRY_DISABLED: "1", VERCEL_TELEMETRY_DISABLED: "1", NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1", CI: "1" } },
  (e, out, err) => done({ found: e?.code !== "ENOENT", out, err })
));
var CLOUDS = ["supabase", "vercel"];
var ID = { supabase: /^[a-z]{20}$/, vercel: /^[a-z0-9][\w-]{0,99}$/i };
var LOGIN = { supabase: "supabase login", vercel: "vercel login" };
var isCloud = (kind2, id) => (kind2 === "supabase" || kind2 === "vercel") && typeof id === "string" && ID[kind2].test(id);
var cloudName = (c) => `${c.kind === "supabase" ? "Supabase project" : "Vercel team"} ${quote(c.name, 60)}`;
var list3 = (x) => Array.isArray(x) ? x.filter(isObject) : [];
var str = (x) => typeof x === "string" ? x : "";
async function read3(kind2, args, exec) {
  const r = await exec(kind2, args);
  if (!r.found) return { ok: false, error: `the ${kind2} command-line tool isn't installed` };
  let value;
  try {
    value = JSON.parse(r.out);
  } catch {
    value = void 0;
  }
  const no = `${r.out}
${r.err}`;
  if (isObject(value) && value._tag !== "Error" && value.status !== "error") return { ok: true, value };
  if (/not.?logged.?in|login_required|access token not provided|unauthori[sz]ed|\b401\b/i.test(no)) return { ok: false, error: `the ${kind2} tool isn't signed in. Run ${LOGIN[kind2]} in your own terminal` };
  if (/not_authorized|forbidden|\b403\b/i.test(no)) return { ok: false, error: `your ${kind2} sign-in may not read this` };
  if (/unknown (?:sub)?command|unrecogni[sz]ed|unknown flag|unknown option/i.test(no)) return { ok: false, error: `this version of the ${kind2} tool can't do it. Update it` };
  return { ok: false, error: `the ${kind2} tool gave no answer Watch can read` };
}
async function findCloud(kind2, wanted, exec = ask) {
  if (kind2 === "vercel") {
    if (!isCloud(kind2, wanted)) return "Give the team's short name, as in vercel.com/<team>.";
    const r2 = await read3(kind2, VERCEL(wanted), exec);
    return r2.ok ? isObject(r2.value.report) ? { kind: kind2, id: wanted, name: wanted } : "The vercel tool gave no answer Watch can read." : `Not added: ${r2.error}.`;
  }
  const r = await read3(kind2, ["projects", "list", "--output-format", "json"], exec);
  if (!r.ok) return `Not added: ${r.error}.`;
  const all2 = list3(r.value.projects).map((p) => ({ kind: kind2, id: str(p.ref) || str(p.id), name: str(p.name) })).filter((c) => isCloud(kind2, c.id)), hits = all2.filter((c) => c.id === wanted || c.name === wanted);
  return hits.length === 1 ? hits[0] : `${hits.length ? "More than one project has that name. Use its ID" : "No such project"}. Yours: ${all2.map((c) => `${quote(c.name, 60)} (${c.id})`).join(", ") || "none"}.`;
}
async function supabase(c, exec) {
  const r = await read3("supabase", ["issues", `--remote=${c.id}`, "--type", "security", "--output-format", "json"], exec);
  if (!r.ok) return r.error;
  const done = list3(r.value.checks).some((x) => x.type === "security" && x.status === "complete");
  if (!Array.isArray(r.value.issues) || !done) return "Supabase could not finish its security check";
  return list3(r.value.issues).map((i) => {
    const entries = list3(i.affected).map((a) => str(a.detail) || str(isObject(a.resource) ? a.resource.name : "")).filter(Boolean).sort(), n = Math.max(entries.length, 1), critical = i.severity === "critical", url = str(i.docs_url);
    return {
      id: `cloud:supabase:${c.id}:${str(i.id)}`,
      check: "cloud",
      item: cloudName(c),
      outcome: critical ? "security" : "notice",
      action: "review",
      checked_at: today(),
      entries,
      change: `${str(i.title) || str(i.id)}${n > 1 ? ` (${n})` : ""}. Supabase calls this ${critical ? "critical" : i.severity === "warning" ? "a warning" : "a note"}`,
      .../^https:\/\/supabase\.com\/[\w./?=&#-]*$/.test(url) ? { source_url: url } : {},
      next: critical ? "Someone may be able to read or change data they shouldn't. Read the source, then change it in a migration and check that the app still works." : str(i.id) === "rls_enabled_no_policy" ? "These tables answer nobody through Supabase's API, which is the safe side. Nothing to do if only your server uses them." : "Read the source to see whether it matters here."
    };
  });
}
var VERCEL = (team) => ["security", "check", "--json", "--limit", "100", "--scope", team];
var POSTURE = {
  "members-no-mfa": { count: true, say: (n) => `${n} team member(s) sign in without a second step`, next: "Turn on two-factor sign-in for them." },
  "members-too-many-owners": { count: true, say: (n) => `${n} team owner(s) to review`, next: "An owner can change everything. Keep it to those who need it." },
  "pats-no-expiration": { count: true, say: (n) => `${n} access token(s) never expire`, next: "Replace them with tokens that end on a date, and delete unused ones." },
  "env-vars-creds-instead-of-oidc": { say: (n) => `${n} long-lived cloud key(s) where a short-lived sign-in (OIDC) is possible`, next: "A leaked long-lived key keeps working until someone switches it off." },
  "depl-no-git-fork-protection": { say: (n) => `${n} project(s) build pull requests from outsiders without asking`, next: "Such a build may read the project's environment variables. Turn on Git fork protection in the project's settings." },
  "proj-no-preview-depl-protection": { say: (n) => `${n} project(s) with preview versions anyone with the address can open`, next: "Turn on Deployment Protection if previews show unfinished work or use real data." },
  "env-vars-non-sensitive": { say: (n) => `${n} environment variable(s) that team members can read back`, next: "Mark the ones that hold a key or password as Sensitive. Others can stay." },
  "env-vars-non-sensitive-stale": { say: (n) => `${n} readable environment variable(s) older than 90 days`, next: "Replace the ones that hold a key or password, and mark them Sensitive." },
  "env-vars-exposed-web-app-fwk": { say: (n) => `${n} environment variable(s) sent to every visitor's browser`, next: "Their names start with a public prefix, such as NEXT_PUBLIC_. That's fine for public values, never for a secret." }
};
async function vercel(c, exec) {
  const r = await read3("vercel", VERCEL(c.id), exec);
  if (!r.ok) return r.error;
  const report = isObject(r.value.report) ? r.value.report : {}, out = [], skipped = [], refused = [];
  for (const [slug2, about2] of Object.entries(POSTURE)) {
    const p = report[slug2], id = `cloud:vercel:${c.id}:${slug2}`;
    if (isObject(p) && p.unavailableReason === "muted") continue;
    if (!isObject(p) || p.unavailable || typeof p.violationsCount !== "number") {
      (isObject(p) && /insufficient|permission|access/i.test(str(p.unavailableReason)) ? refused : skipped).push(slug2);
      continue;
    }
    if (!p.violationsCount) continue;
    const entries = about2.count ? [] : [...new Set(list3(p.samples).flatMap((s) => Array.isArray(s.samples) ? list3(s.samples).map((x) => `${str(s.label)} / ${str(x.label)}`) : [str(s.label)]))].sort();
    out.push({ id, check: "cloud", item: cloudName(c), outcome: "notice", action: "review", checked_at: today(), change: about2.say(`${p.violationsCount}${p.truncated ? "+" : ""}`), next: about2.next, source_url: "https://vercel.com/docs/cli/security", ...entries.length ? { entries } : {} });
  }
  if (skipped.length === Object.keys(POSTURE).length) return "Vercel answered, but with none of the checks Watch knows";
  if (refused.length) out.push(unknown2(c, `your account in this team may not read ${refused.join(", ")}`, ":refused"));
  if (skipped.length) out.push(unknown2(c, `Vercel gave no answer for ${skipped.join(", ")}`, ":some"));
  return out;
}
var unknown2 = (c, why, part = "") => ({ id: `unknown:cloud:${c.kind}:${c.id}${part}`, check: "cloud", item: cloudName(c), change: `Not checked: ${why}`, outcome: "unknown", action: "review", checked_at: today() });
async function checkClouds(clouds, exec = ask) {
  return (await mapLimit(clouds, 3, async (c) => {
    const r = await (c.kind === "supabase" ? supabase : vercel)(c, exec);
    return typeof r === "string" ? [unknown2(c, r)] : r;
  })).flat();
}

// src/database.ts
function statements(sql) {
  const out = [];
  let text5 = "", line2 = 1, from = 0;
  const token = /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|\$(\w*)\$[\s\S]*?(?:\$\1\$|$)|'(?:[^']|'')*(?:'|$)|"[^"]*(?:"|$)|;|\n|[^-/$'";\n]+|[\s\S]/g;
  const done = () => {
    if (text5.trim()) out.push({ text: text5.trim(), line: from });
    text5 = "";
    from = 0;
  };
  for (const [t] of sql.matchAll(token)) {
    if (t === ";") done();
    else if (t.startsWith("--") || t.startsWith("/*")) text5 += " ";
    else {
      if (!from && t.trim()) from = line2 + (t.slice(0, t.search(/\S/)).match(/\n/g)?.length ?? 0);
      text5 += t;
    }
    line2 += t.match(/\n/g)?.length ?? 0;
  }
  done();
  return out;
}
var PART2 = String.raw`(?:"[^"]+"|[\w$]+)`;
var NAME2 = `${PART2}(?:\\s*\\.\\s*${PART2})?`;
function table(ref) {
  const parts3 = [...ref.matchAll(/"([^"]+)"|([\w$]+)/g)].map((m) => m[1] ?? m[2].toLowerCase());
  return parts3.length === 1 ? parts3[0] : parts3[0] === "public" ? parts3[1] : void 0;
}
function inside3(s, at2) {
  let depth = 0;
  for (let i = at2; i < s.length; i++) {
    if (s[i] === "'") {
      i = s.indexOf("'", i + 1);
      if (i < 0) break;
    } else if (s[i] === "(") depth++;
    else if (s[i] === ")" && !--depth) return s.slice(at2 + 1, i);
  }
  return s.slice(at2 + 1);
}
var always = (x) => x !== void 0 && /^(?:true|1\s*=\s*1|'1'\s*=\s*'1')$/i.test(x.replace(/::\w+/g, "").replace(/^[\s(]+|[\s)]+$/g, ""));
var BOTH = ["anon", "authenticated"];
var PRIVATE = /^(?:(?:\w+_)?e?mail(?:_address)?|(?:\w+_)?phone(?:_number)?|mobile|(?:home|street|shipping|billing|postal|delivery)_address|address(?:_line)?_?\d?|(?:\w+_)?password(?:_hash)?|(?:\w+_)?(?:access|refresh|auth|api|session|reset|invite)_token|(?:\w+_)?(?:api|secret|private)_key|(?:client_)?secret|ssn|passport\w*|tax_id|iban|birth_?da(?:te|y)|date_of_birth|dob|stripe_customer_id|ip_address)$/i;
var CLOSED_FROM = "20261030";
function openTables(files) {
  const tables = /* @__PURE__ */ new Map();
  let everyTable = false, futureClosed = false;
  for (const { file: file3, body } of files) {
    const newer = (file3.match(/(?:^|\/)(\d{8})\d*_/)?.[1] ?? "") >= CLOSED_FROM;
    const run3 = (text5, line2) => {
      const at2 = { file: file3, line: line2 }, s = text5.replace(/\s+/g, " "), find = (re) => s.match(new RegExp(`^${re}`, "i"));
      let m = find(`create (?:unlogged )?table (?:if not exists )?(${NAME2})`);
      if (m) {
        const name = table(m[1]);
        if (name === void 0 || tables.has(name)) return;
        const open3 = s.indexOf("("), columns = /* @__PURE__ */ new Set();
        if (open3 > 0) for (const c of split(inside3(s, open3))) {
          const n = c.trim().match(/^(?:"([^"]+)"|(\w+))\s/);
          if (n && !/^(?:constraint|primary|foreign|unique|check|exclude|like)$/i.test(n[2] ?? "")) columns.add((n[1] ?? n[2]).toLowerCase());
        }
        tables.set(name, { ...at2, rls: false, columns, policies: /* @__PURE__ */ new Map(), reach: new Set(newer || futureClosed ? [] : BOTH), byDate: newer && !futureClosed });
        return;
      }
      if (m = find(`drop table (?:if exists )?(.+?)(?: cascade| restrict)?$`)) {
        for (const x of m[1].split(",")) {
          const n = table(x.trim());
          if (n !== void 0) tables.delete(n);
        }
        return;
      }
      if (m = find(`alter table (?:if exists )?(?:only )?(${NAME2}) (.*)`)) {
        const name = table(m[1]), t = name === void 0 ? void 0 : tables.get(name), rest = m[2];
        if (!t) return;
        if (/\benable row level security\b/i.test(rest)) t.rls = true;
        if (/\bdisable row level security\b/i.test(rest)) {
          t.rls = false;
          Object.assign(t, at2);
        }
        const to = rest.match(new RegExp(`^rename to (${PART2})`, "i")), schema = rest.match(/^set schema "?(\w+)/i);
        if (to || schema) tables.delete(name);
        if (to) tables.set(table(to[1]), t);
        for (const c of rest.matchAll(/\badd (?:column )?(?:if not exists )?"?(\w+)"? /gi)) t.columns.add(c[1].toLowerCase());
        for (const c of rest.matchAll(/\bdrop column (?:if exists )?"?(\w+)/gi)) t.columns.delete(c[1].toLowerCase());
        return;
      }
      if (m = find(`create policy (${PART2}) on (${NAME2})(.*)`)) {
        const t = tables.get(table(m[2]) ?? "\0"), rest = m[3];
        if (!t) return;
        const using = rest.search(/\busing ?\(/i), check2 = rest.search(/\bwith check ?\(/i), head2 = rest.slice(0, Math.min(...[using, check2].map((i) => i < 0 ? rest.length : i)));
        const [u, c] = [using, check2].map((i) => i < 0 ? void 0 : inside3(rest, rest.indexOf("(", i))), command = head2.match(/\bfor (all|select|insert|update|delete)\b/i)?.[1].toLowerCase() ?? "all";
        t.policies.set(m[1].replaceAll('"', ""), { ...at2, command, restrictive: /\bas restrictive\b/i.test(head2), roles: (head2.match(/\bto (.+?)$/i)?.[1] ?? "public").split(",").map((r) => r.trim().replaceAll('"', "").toLowerCase()), open: command === "insert" ? always(c) : always(u) });
        return;
      }
      if (m = find(`drop policy (?:if exists )?(${PART2}) on (${NAME2})`)) {
        tables.get(table(m[2]) ?? "\0")?.policies.delete(m[1].replaceAll('"', ""));
        return;
      }
      if (m = find(`alter policy (${PART2}) on (${NAME2})(.*)`)) {
        const p = tables.get(table(m[2]) ?? "\0")?.policies.get(m[1].replaceAll('"', "")), i = m[3].search(/\busing ?\(/i), to = m[3].match(/^ rename to (.+)$/i);
        if (p && i >= 0) p.open = always(inside3(m[3], m[3].indexOf("(", i)));
        if (p && to) {
          const all2 = tables.get(table(m[2])).policies;
          all2.delete(m[1].replaceAll('"', ""));
          all2.set(to[1].replaceAll('"', ""), p);
        }
        return;
      }
      const role = /\b(?:to|from) .*\b(?:anon|authenticated|public)\b/i;
      if (/^alter default privileges\b.*\brevoke (?:all|select)\b.*\bon tables from\b.*\banon\b/i.test(s)) {
        futureClosed = true;
        return;
      }
      if ((m = find(`(grant|revoke) (.+?) on (?:table )?(.+?) (?:to|from) (.+)$`)) && role.test(s)) {
        const all2 = /^all tables in schema (?:"?\w+"?, ?)*"?public"?/i.test(m[3]), names = all2 ? [...tables.keys()] : m[3].split(",").map((x) => table(x.trim()));
        const opens = m[1].toLowerCase() === "grant";
        if (!(opens ? /\b(?:all|select|update|delete)\b/i : /\ball\b/i).test(m[2])) return;
        const who2 = BOTH.filter((r) => new RegExp(`\\b${r}\\b`, "i").test(m[4]) || opens && /\bpublic\b/i.test(m[4]));
        for (const n of names) {
          const t = n === void 0 ? void 0 : tables.get(n);
          if (t && !opens) t.byDate = false;
          if (t) for (const w of who2) if (opens) t.reach.add(w);
          else t.reach.delete(w);
        }
        return;
      }
      const block = s.match(/^(?:do|create (?:or replace )?(?:function|procedure))\b/i) ? text5.match(/\$(\w*)\$([\s\S]*)\$\1\$/)?.[2] : void 0;
      if (block !== void 0) {
        if (/enable\s+row\s+level\s+security/i.test(block) && /%[Is]|\|\||\bquote_ident\b/i.test(block)) everyTable = true;
        else if (/^do\b/i.test(s)) for (const x of statements(block)) run3(x.text.replace(/^(?:begin|if\b[\s\S]*?\bthen|else)\s+/i, ""), line2);
      }
    };
    for (const x of statements(body)) run3(x.text, x.line);
  }
  const out = [];
  for (const [name, t] of tables) {
    if (!t.reach.size && t.byDate && !t.rls && !everyTable) out.push({ table: name, what: "new", who: "anyone", file: t.file, line: t.line });
    if (!t.reach.size) continue;
    if (!t.rls) {
      if (!everyTable) out.push({ table: name, what: "off", who: t.reach.has("anon") ? "anyone" : "anyone who signs up", file: t.file, line: t.line });
      continue;
    }
    const all2 = [...t.policies.values()];
    for (const p of all2) {
      const every = p.roles.includes("public"), who2 = t.reach.has("anon") && (every || p.roles.includes("anon")) ? "anyone" : t.reach.has("authenticated") && (every || p.roles.includes("authenticated")) ? "anyone who signs up" : void 0;
      if (!who2 || !p.open || p.restrictive || all2.some((x) => x.restrictive)) continue;
      const base = { table: name, who: who2, file: p.file, line: p.line };
      if (["all", "update", "delete"].includes(p.command)) out.push({ ...base, what: "write" });
      else if (p.command === "select") {
        const held = [...t.columns].filter((c) => PRIVATE.test(c));
        if (held.length) out.push({ ...base, what: "read", detail: held.slice(0, 3).join(", ") });
      }
    }
  }
  return out;
}
function split(s) {
  const out = [];
  let depth = 0, at2 = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "'") {
      i = s.indexOf("'", i + 1);
      if (i < 0) break;
    } else if (s[i] === "(") depth++;
    else if (s[i] === ")") depth--;
    else if (s[i] === "," && !depth) {
      out.push(s.slice(at2, i));
      at2 = i + 1;
    }
  }
  return [...out, s.slice(at2)];
}
var PEOPLE = /^(?:users?|profiles?|accounts?|customers?|members?|orders?|payments?|invoices?|messages?|chats?|conversations?|bookings?|patients?|contacts?|subscribers?)$/i;
var blank2 = (s) => s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (c) => c.replace(/[^\n]/g, " "));
function openRules(body, now = Date.now()) {
  const code = blank2(body), out = [], stack = [];
  for (const m of code.matchAll(/\bmatch\s+(\/\S+)\s*\{|\ballow\s+([\w\s,]+?)\s*(?::\s*if\s+(?:([^;{}]+?)(?=\s*\})|([^;]+);)|;|(?=\s*\}))|[{}]/g)) {
    if (m[1]) {
      stack.push(m[1]);
      continue;
    }
    if (m[0] === "{") {
      stack.push(void 0);
      continue;
    }
    if (m[0] === "}") {
      stack.pop();
      continue;
    }
    const when2 = (m[3] ?? m[4] ?? "true").replace(/\s+/g, " ").replace(/^\((.*)\)$/, "$1").trim(), date = when2.match(/^request\.time < timestamp\.date\( ?(\d{4}), ?(\d{1,2}), ?(\d{1,2}) ?\)$/);
    const until = date ? `${date[1]}-${date[2].padStart(2, "0")}-${date[3].padStart(2, "0")}` : void 0;
    const who2 = when2 === "true" || until && Date.parse(until) > now ? "anyone" : /^request\.auth(?:\.uid)? ?!= ?null$/.test(when2) ? "anyone who signs up" : void 0;
    if (!who2) continue;
    const path = stack.filter((p) => Boolean(p)).join("").replace(/^\/databases\/\{\w+\}\/documents|^\/b\/\{\w+\}\/o/, "") || "/", methods = m[2].split(",").map((x) => x.trim()), whole = /\{\w+=\*\*\}/.test(path);
    const last = path.split("/").filter((p) => p && !p.startsWith("{")).pop() ?? "", line2 = code.slice(0, m.index).split("\n").length, base = { path, who: who2, line: line2, ...until ? { until } : {} };
    if (methods.some((x) => ["write", "update", "delete"].includes(x)) && (who2 === "anyone" || whole || PEOPLE.test(last))) out.push({ ...base, what: "write" });
    else if (methods.some((x) => ["read", "list"].includes(x)) && (PEOPLE.test(last) || whole && path.split("/").length === 2)) out.push({ ...base, what: "read" });
  }
  return out;
}
function openJson(body) {
  const j = parseLoose(body), out = [], yes = (x) => x === true || x === "true", signed = (x) => typeof x === "string" && /^auth(?:\.uid)?\s*!==?\s*null$/.test(x.trim());
  const line2 = (key3, path) => {
    const name = path.split("/").pop(), from = name ? Math.max(0, body.indexOf(`"${name}"`)) : 0, at2 = body.indexOf(`"${key3}"`, from);
    return at2 < 0 ? 1 : body.slice(0, at2).split("\n").length;
  };
  const walk = (o, path) => {
    const w = o[".write"], r = o[".read"], top = path === "", name = path.split("/").pop();
    if (yes(w) || signed(w) && (top || PEOPLE.test(name))) out.push({ path: path || "/", what: "write", who: yes(w) ? "anyone" : "anyone who signs up", line: line2(".write", path) });
    else if ((yes(r) || signed(r)) && (top || PEOPLE.test(name))) out.push({ path: path || "/", what: "read", who: yes(r) ? "anyone" : "anyone who signs up", line: line2(".read", path) });
    for (const [k, v] of Object.entries(o)) if (isObject(v)) walk(v, `${path}/${k}`);
  };
  if (isObject(j) && isObject(j.rules)) walk(j.rules, "");
  return out;
}
var list4 = (xs) => {
  const u = [...new Set(xs)];
  return u.length > 6 ? `${u.slice(0, 6).join(", ")} and ${u.length - 6} more` : u.join(", ");
};
var show = (path) => {
  const p = path.replace(/\/\{\w+=\*\*\}/g, "/\u2026");
  return p === "/" || p === "/\u2026" ? "everything" : p;
};
var LIVE = "These are the files in the project. The live database can differ if someone changed it in the dashboard, so look there too.";
function checkDatabases(repos) {
  const out = [];
  for (const repo of repos) {
    const files = repo.files.filter((f) => !isSample(f) && !/(^|\/)(?:examples?|demos?|tests?|e2e|__tests__)\//i.test(f)), sql = /* @__PURE__ */ new Map();
    for (const f of files) {
      const m = f.match(/^((?:.*\/)?supabase\/)migrations\/(?:[^/]+\.sql|[^/]+\/migration\.sql)$/);
      if (m) sql.set(m[1], [...sql.get(m[1]) ?? [], f]);
    }
    const holes = [], unread2 = [];
    for (const group2 of sql.values()) holes.push(...openTables(group2.sort().flatMap((file3) => {
      const body = sourceText(repo, file3);
      if (body === void 0) unread2.push(file3);
      return body ? [{ file: file3, body }] : [];
    })));
    const missed2 = (file3) => out.push({ id: `unknown:database:${repo.path}:${file3}`, check: "code", item: `${repo.name}/${file3}`, change: "Not checked: it could not be read, so what it opens is not known", outcome: "unknown", action: "review", checked_at: today() });
    unread2.forEach(missed2);
    const fresh = holes.filter((h) => h.what === "new"), add2 = (what, change2, next, at2, entries) => out.push({ id: `database:${repo.path}:${what}`, check: "code", item: `database rules in ${repo.name}`, outcome: what === "new" ? "notice" : "security", action: "review", checked_at: today(), confidence: "low", change: change2, next: `${next} ${LIVE}`, entries, matches: at2.map((x) => ({ repo: repo.name, file: x.file, line: x.line, kind: "live" })) });
    const off = holes.filter((h) => h.what === "off"), write = holes.filter((h) => h.what === "write"), read4 = holes.filter((h) => h.what === "read");
    const say2 = (h) => `${h.table}: ${h.who}${h.detail ? ` can read ${h.detail}` : ""}`;
    if (off.length) add2("off", `Row level security is not switched on for ${off.length} Supabase table${off.length > 1 ? "s" : ""}: ${list4(off.map((h) => h.table))}. ${off.some((h) => h.who === "anyone") ? "Anyone with the app's public key" : "Anyone who signs up"} could read and change what is in ${off.length > 1 ? "them" : "it"}`, "Switch it on for each table in a new migration, and add a policy that says who may do what. Without a policy, the app itself can't read the table with the public key either.", off, off.map((h) => h.table));
    if (fresh.length) add2("new", `Row level security is not switched on for ${list4(fresh.map((h) => h.table))}. Since 30 October 2026 Supabase keeps a new table closed until you give access, so this may be fine today. If your project still opens new tables by itself, or once access is given, anyone could read and change what is in ${fresh.length > 1 ? "them" : "it"}`, "Switch it on in a new migration, before anything gets access.", fresh, fresh.map((h) => h.table));
    if (write.length) add2("write", `A policy lets everyone change or delete rows in ${list4(write.map((h) => h.table))}`, "Limit the policy to the person's own rows, for example with auth.uid() = user_id.", write, write.map(say2));
    if (read4.length) add2("read", `A policy lets everyone read private details in ${list4(read4.map((h) => h.table))}`, "Limit the policy to the person's own row, or move the private columns to a table of their own.", read4, read4.map(say2));
    const rules = files.filter((f) => /\.rules$/.test(f) || /(^|\/)database(?:\.rules|-rules)\.json$/.test(f)).flatMap((file3) => {
      const body = sourceText(repo, file3);
      if (!body || file3.endsWith(".rules") && !/service\s+(?:cloud\.firestore|firebase\.storage)/.test(body)) return [];
      try {
        return (file3.endsWith(".rules") ? openRules(body) : openJson(body)).map((r) => ({ ...r, file: file3 }));
      } catch {
        missed2(file3);
        return [];
      }
    });
    const worst = ["write", "read"].flatMap((what) => ["anyone", "anyone who signs up"].map((who2) => rules.filter((r) => r.what === what && r.who === who2))).find((x) => x.length);
    if (worst) add2("firebase", `Firebase rules let ${worst[0].who} ${worst[0].what === "write" ? "change" : "read"} ${list4(worst.map((r) => show(r.path)))}`, 'Write a rule for each collection that checks who is asking, for example request.auth.uid == userId. Keep "if true" only for what is public on purpose, and only for reading.', rules, rules.map((r) => `${show(r.path)}: ${r.who} can ${r.what === "write" ? "change it" : "read it"}${r.until ? ` until ${r.until}` : ""}`));
  }
  return out;
}

// src/exposed.ts
var START = 4096;
var starts = (...bytes) => (b) => bytes.every((x, i) => b[i] === x);
var text4 = (re) => (b) => {
  const s = new TextDecoder().decode(b).replace(/^\uFEFF/, "");
  return !/^\s*<(?!\?php)/.test(s) && re.test(s);
};
var ENV2 = text4(/^\s*(?:export\s+)?[A-Z][A-Z0-9_]+\s*=/m);
var SQL = text4(/^\s*(?:--|\/\*|(?:CREATE|INSERT|DROP|SET|BEGIN|PRAGMA|USE|LOCK)\b)/i);
var ZIP = starts(80, 75, 3, 4);
var GZIP = starts(31, 139);
var SQLITE = text4(/^SQLite format 3/);
var LISTING = (b) => /<title>\s*(?:Index of|Directory listing for) \//i.test(new TextDecoder().decode(b));
var KINDS3 = {
  settings: "a settings file, which usually holds passwords and keys",
  code: "the project's git data, from which its code and history can be rebuilt",
  copy: "a copy of the database or the site",
  key: "a password or a private key",
  log: "an error log, which can show how the site works inside"
};
function probes(host2) {
  const all2 = (kind2, is, ...paths) => paths.map((path) => ({ path, kind: kind2, is })), name = host2.replace(/^www\./, "");
  return [
    ...all2("settings", ENV2, "/.env", "/.env.local", "/.env.production", "/.env.backup", "/.env.bak"),
    ...all2("settings", text4(/DB_PASSWORD/), "/wp-config.php.bak", "/wp-config.php.old", "/wp-config.php~", "/wp-config.txt"),
    ...all2("settings", text4(/"(?:password|connection)"/), "/config.production.json", "/.vscode/sftp.json"),
    ...all2("code", text4(/^(?:ref: refs\/|[0-9a-f]{40}\s*$)/), "/.git/HEAD"),
    ...all2("code", SQLITE, "/.svn/wc.db"),
    ...all2("copy", SQL, "/backup.sql", "/dump.sql", "/database.sql", "/db.sql", `/${name}.sql`),
    ...all2("copy", GZIP, "/backup.sql.gz", "/dump.sql.gz", "/database.sql.gz", "/backup.tar.gz", `/${name}.tar.gz`),
    ...all2("copy", ZIP, "/backup.zip", "/site.zip", "/www.zip", `/${name}.zip`),
    ...all2("copy", SQLITE, "/database.sqlite", "/db.sqlite3", "/data.db"),
    ...all2("copy", LISTING, "/backup/", "/backups/"),
    ...all2("key", text4(/aws_access_key_id/i), "/.aws/credentials"),
    ...all2("key", text4(/^-----BEGIN [A-Z ]*PRIVATE KEY-----/), "/id_rsa", "/.ssh/id_rsa", "/server.key"),
    ...all2("key", text4(/^[^\s:<]+:(?:\$|\{SHA\})/), "/.htpasswd"),
    ...all2("log", text4(/PHP (?:Notice|Warning|Fatal|Deprecated|Parse)/), "/wp-content/debug.log")
  ];
}
async function head(r) {
  const out = new Uint8Array(START);
  let n = 0;
  if (!r.body) return out.slice(0, 0);
  const reader = r.body.getReader();
  try {
    while (n < START) {
      const { done, value } = await reader.read();
      if (done) break;
      const part = value.subarray(0, START - n);
      out.set(part, n);
      n += part.length;
    }
  } finally {
    reader.cancel().catch(() => {
    });
  }
  return out.slice(0, n);
}
async function checkExposed({ host: host2, url }, f = fetch) {
  const origin2 = new URL(url).origin, list5 = probes(new URL(url).hostname), common = { check: "site", item: `website ${host2}`, checked_at: today(), action: "review" };
  const unclear = [];
  let inARow = 0;
  const open3 = (await mapLimit(list5, 2, async (p) => {
    const skip = (why) => {
      unclear.push(`${p.path}: ${why}`);
      inARow++;
      return [];
    };
    if (inARow >= 4) {
      unclear.push(`${p.path}: not asked, because the site stopped answering`);
      return [];
    }
    try {
      const r = await f(origin2 + p.path, { redirect: "manual", signal: AbortSignal.timeout(15e3), headers: { "user-agent": "maxwatch", range: `bytes=0-${START - 1}`, "accept-encoding": "identity" } });
      if (r.status === 429 || r.status >= 500 || r.headers.has("cf-mitigated") || r.headers.has("x-vercel-mitigated")) {
        await r.body?.cancel();
        return skip(r.status === 429 ? "too many requests" : r.status >= 500 ? `HTTP ${r.status}` : "a firewall stopped it");
      }
      inARow = 0;
      if (!r.ok) {
        await r.body?.cancel();
        return [];
      }
      return p.is(await head(r)) ? [p] : [];
    } catch (e) {
      return skip(e.name === "TimeoutError" ? "timed out" : "could not connect");
    }
  })).flat();
  const out = [];
  if (open3.length) out.push({
    ...common,
    id: `files:${host2}`,
    outcome: "security",
    change: `Anyone can download ${open3.length > 1 ? `${open3.length} files` : "a file"} that should not be public`,
    entries: open3.map((p) => `${p.path}: ${KINDS3[p.kind]}`),
    next: "Take it off the site first, and clear the cache of a service such as Cloudflare. Then act as if others have it: replace every password and key in it, and if it holds people's data, find out what you have to tell them."
  });
  if (unclear.length) out.push({ ...common, id: `unknown:files:${host2}`, outcome: "unknown", change: `Not checked for public files: ${unclear.length} of ${list5.length} names got no clear answer`, entries: unclear });
  return out;
}

// src/risky.ts
import { execFileSync as execFileSync3 } from "node:child_process";
import { createHash as createHash2 } from "node:crypto";
import { extname as extname5 } from "node:path";
var isTest2 = (f) => /(^|\/)(tests?|specs?|e2e|__tests__|__mocks__|fixtures?|mocks?|testdata|examples?|stories)\/|[._-](test|spec|fixture|mock|stories)s?\.|(^|\/)test_[^/]*$/i.test(f);
var lineAt = (s, i) => s.slice(0, i).split("\n").length;
var uncomment3 = (body) => body.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).replace(/^[ \t]*(?:\/\/|#(?!\[)).*$/gm, "");
var envFile = (f) => /(^|\/)\.env[^/]*$/.test(f);
var envSample = (f) => /example|sample|template|\.dist$|defaults?$|\.test$|\.schema$|vault$/i.test(f);
var FRONT = "(?:NEXT_PUBLIC|VITE|REACT_APP|EXPO_PUBLIC|NUXT_PUBLIC|GATSBY|PUBLIC)";
var LEAK = new RegExp(String.raw`(?<![\w$])${FRONT}_(?:\w*(?:SERVICE_ROLE|SECRET_KEY|SECRET_ACCESS_KEY|CLIENT_SECRET|API_SECRET|JWT_SECRET|AUTH_SECRET|WEBHOOK_SECRET|PRIVATE_KEY|ADMIN_KEY|DB_PASSWORD)\w*|\w*(?:OPENAI|ANTHROPIC|CLAUDE|OPENROUTER|GROQ|MISTRAL|DEEPSEEK|REPLICATE|ELEVENLABS|RESEND|SENDGRID)_(?:API_)?(?:KEY|TOKEN))(?![\w$])`, "g");
var frontSecrets = (line2) => !/(?:PUBLIC|VITE|REACT_APP|GATSBY)_/.test(line2) ? [] : [...new Set([...line2.matchAll(LEAK)].map((m) => m[0]))];
function checkFront(repo) {
  const found = /* @__PURE__ */ new Map();
  scanLines(repo, {}, (line2, at2) => {
    if (at2.kind !== "test" && at2.kind !== "doc") for (const n of frontSecrets(line2)) found.set(n, [...found.get(n) ?? [], { repo: repo.name, ...at2 }]);
  });
  return [...found].map(([name, matches]) => ({
    id: `front:${repo.path}:${name}`,
    check: "code",
    item: `${name} in ${repo.name}`,
    outcome: "security",
    action: "replace",
    checked_at: today(),
    confidence: "low",
    matches,
    change: `The name starts with ${name.match(new RegExp(`^${FRONT}_`))[0]}, which tells the build to put the value into the pages, where every visitor can read it. The rest of the name says it is a secret`,
    next: "If it holds a real key: make a new one and switch the old one off, give it a name without that beginning, and use it only on the server."
  }));
}
var WORDS = /^(?:[a-z]+(?:[-_][a-z]+)+|(?:test|changeme)\w*)$/i;
var LOCAL = /* @__PURE__ */ new Set(["b0f3a96ded759f6c5f13d27881ffcbfd7821fd6bb5858b0ab819e7a187e46452", "7f59edafa4d502ca0156b8fddf28394634d77b1843838b5783a7c9c95fcbd32f", "c85debb55f2f204d868cc1552c42faa143b4c675f61363ab040dd50b5b5304cd"]);
var withoutLocal = (body) => body.replace(/\bsb_secret_[\w-]+|\b[0-9a-f]{64}\b|\b[0-9a-f]{32}\b/g, (k) => LOCAL.has(createHash2("sha256").update(k).digest("hex")) ? "local" : k);
function checkEnv(repo) {
  if (!repo.git) return [];
  const held = repo.files.filter((f) => envFile(f) && !envSample(f) && !isSample(f) && !isTest2(f)).filter((f) => {
    const body = withoutLocal(sourceText(repo, f) ?? "");
    return knownIn(body) || body.split("\n").some((l) => {
      const m = l.match(/^\s*(?:export\s+)?(\w+)\s*=\s*["']?([^"'\s#]{12,})/);
      return m && !new RegExp(`^${FRONT}_`).test(m[1]) && /SECRET|TOKEN|PASSW|(?:^|_)KEY$|DATABASE_URL|DB_URL/i.test(m[1]) && !/PUBLIC|PUBLISHABLE/i.test(m[1]) && !/example|^eyJ|placeholder|change[-_]?me|your[-_]|xxx|localhost|127\.0\.0\.1|postgres:postgres|<|\$\{|dummy|insecure|^sb_publishable_|^pk_|^phc_|^(?:test|local|dev)[-_]|^op:\/\/|^encrypted:/i.test(m[2]) && !WORDS.test(m[2]);
    });
  });
  if (!held.length) return [];
  let shared = /* @__PURE__ */ new Set();
  try {
    shared = new Set(execFileSync3("git", ["-c", "core.fsmonitor=false", "-C", repo.parts?.find((p) => !p.at)?.dir ?? repo.path, "ls-files", "-z", "--cached", "--", ...held], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\0"));
  } catch {
  }
  const already = held.some((f) => shared.has(f)), what = held.length > 3 ? `${held.length} files` : held.join(", ");
  return [{
    id: `env:${repo.path}:${already ? "shared" : "open"}`,
    check: "code",
    item: `.env files in ${repo.name}`,
    outcome: "security",
    action: "review",
    checked_at: today(),
    confidence: "low",
    matches: held.map((file3) => ({ repo: repo.name, file: file3, line: 1, kind: "config" })),
    change: already ? `Git keeps ${what}, with what look like keys or passwords in it. Everyone with the code has them` : `Nothing tells git to leave out ${what}, so the next commit can take the keys in it along`,
    next: already ? "Make new keys and switch the old ones off, because git keeps old versions. Then add .env* to .gitignore and run git rm --cached on the file." : "Add .env* to .gitignore, and !.env.example if you share a sample. Do it before the next commit."
  }];
}
function crossSite(body) {
  const code = uncomment3(body), out = [], at2 = (i, sure) => out.push({ line: lineAt(code, i), sure });
  for (const m of code.matchAll(/\bcors\w*\s*\(\s*(?:[\w.]+\s*,\s*)?\{([^{}]{0,400})\}/gi)) if (/credentials\s*:\s*true/.test(m[1])) {
    if (/origin\s*:\s*true/.test(m[1])) at2(m.index, true);
    else if (/origin\s*:\s*["']\*["']/.test(m[1])) at2(m.index, false);
  }
  for (const m of code.matchAll(/CORSMiddleware([^)]{0,500})/g)) if (/allow_origins\s*=\s*\[\s*["']\*["']\s*\]/.test(m[1]) && /allow_credentials\s*=\s*True/.test(m[1])) at2(m.index, true);
  const django = code.match(/^\s*CORS_(?:ALLOW_ALL_ORIGINS|ORIGIN_ALLOW_ALL)\s*=\s*True/m);
  if (django && /^\s*CORS_ALLOW_CREDENTIALS\s*=\s*True/m.test(code)) at2(django.index + django[0].search(/\S/), true);
  if (/Access-Control-Allow-Credentials["'`]?\s*(?:,|:|,?\s*value\s*:|["'`]?\s*\]?\s*=)\s*(?:value\s*:\s*)?["'`]?true/i.test(code)) for (const m of code.matchAll(/Access-Control-Allow-Origin["'`]?\s*\]?\s*[,:=]\s*(?:value\s*:\s*)?([^\n]{1,120})/gi)) {
    const value = m[1].trim();
    if (/^["'`]\*["'`]/.test(value)) at2(m.index, false);
    else {
      const name = value.match(/^([A-Za-z_$][\w$]*)/)?.[1], direct = /^(?:await\s+)?(?:req|request|event|c|ctx)\b[^,;]*origin/i.test(value);
      const given = name && new RegExp(`\\b${name.replace(/\$/g, "\\$")}\\s*=\\s*[^;\\n]*(?:headers|header\\()[^;\\n]*origin`, "i").test(code);
      if ((direct || given) && !/allow(?:ed|list)|whitelist|trusted|\.includes\(|\.has\(|\.test\(|\.endsWith\(|\.match\(|origin\s*[!=]==?\s*["'`\w]|["'`]\s*[!=]==?\s*origin/i.test(code.replace(/Access-Control-Allow-\w+/gi, ""))) at2(m.index, true);
    }
  }
  return out;
}
var CLEAN = /saniti[sz]e|purif|\bxss\b|escape|safe|JSON\.stringify|highlight|shiki|prism|hljs|katex|mermaid|(?:dark|light|code)Html|svg|\bicons?\b|\bcss\b|styles?\b|theme|script\b|^\s*t\s*\(|^\s*["'][^"']*["']\s*$|^\s*`[^`$]*`\s*$/i;
var OWN = /^\s*[A-Z][A-Z0-9_]+\s*(?:$|\(|\[)/;
function rawHtml(body, ext) {
  const code = uncomment3(body), out = [], lines = body.split("\n");
  if (/\bDOMPurify\b|\bsaniti[sz]e\w*\s*\(|Saniti[sz]er\s*\(|\bxss\s*\(/.test(code)) return [];
  const see = (raw, i) => {
    const expr = raw.replace(/\$\{\s*[A-Z][A-Z0-9_]+\b[^}]*\}/g, "");
    if (!expr.trim() || CLEAN.test(expr) || OWN.test(expr)) return;
    const name = expr.trim().match(/^[A-Za-z_$][\w$]*/)?.[0], from = name && code.match(new RegExp(`\\b(?:const|let|var)\\s+(?:${name}|\\{[^}]*\\b${name}\\b[^}]*\\}|\\[\\s*${name}\\b[^\\]]*\\])\\s*(?::[^=]+)?=\\s*([\\s\\S]{0,400}?)(?:;|\\n\\s*(?:const|let|var|return|if|function|export|<))`))?.[1];
    if (/renderToString/.test(from ?? "") || /\bfrom\s+["']katex/.test(code) && /useMemo/.test(from ?? "")) return;
    if (from && (CLEAN.test(from.trim()) || OWN.test(from))) return;
    if (name && /useState/.test(from ?? "") && new RegExp(`set${name[0].toUpperCase()}${name.slice(1)}\\s*\\([^;\\n]*(?:${CLEAN.source.split("|^")[0]})`, "i").test(code)) return;
    const line2 = lineAt(code, i);
    if (/saniti[sz]e|\bescaped\b|trusted|nosemgrep/i.test(lines.slice(Math.max(0, line2 - 4), line2).join("\n"))) return;
    out.push(line2);
  };
  for (const m of code.matchAll(/dangerouslySetInnerHTML\s*=\s*\{\s*\{\s*__html\s*:\s*([\s\S]{1,300}?)\}\s*\}/g)) if (!/<(?:script|style|Script)\b[^<]*$/.test(code.slice(Math.max(0, m.index - 400), m.index))) see(m[1].replace(/,\s*$/, ""), m.index);
  if (ext === ".vue") for (const m of code.matchAll(/\sv-html\s*=\s*"([^"]+)"/g)) see(m[1], m.index);
  if (ext === ".svelte") for (const m of code.matchAll(/\{@html\s+([^}]+)\}/g)) see(m[1], m.index);
  return out;
}
var TIED = /\b(?:user|session|auth|member|account|profile|me|caller|viewer|claims|owner|currentUser)\??\.(?:user\??\.)?(?:id|sub|uid|userId|email)\b|\b(?:user|owner|author|member|created_by|creator|customer|account|org|organi[sz]ation|team|tenant|workspace)_?id\b|\bcreated_?by\b|\bsession\.\w|\bverify\w*\s*\(|admin|\brole\b|permission|\bcan[A-Z]\w*\(|\bauthori[sz]e\w*\s*\(|belongs|ownership|service_?role(?!_?key)/i;
function looseRecords(repo) {
  return handlerBodies(repo).flatMap(({ path, file: file3, line: line2, code, whole }) => {
    if (!/\bparams\b|\bquery\b|searchParams/.test(code)) return [];
    const admin = new Set([...whole.matchAll(/\b(?:const|let)\s+(\w+)\s*=\s*(?:await\s+)?create\w*\s*(?:<[^>]*>)?\(([^;]{0,300})/g)].filter((m) => /SERVICE_ROLE|SECRET_KEY/i.test(m[2]) || /create\w*(?:admin|service)/i.test(m[0])).map((m) => m[1]));
    for (const m of code.matchAll(/\b(\w*(?:admin|service)\w*)\s*(?:\(\))?\s*\.\s*from\s*\(/gi)) admin.add(m[1]);
    const supabase2 = [...code.matchAll(/\b(\w+)\s*(?:\(\))?\s*\.\s*from\s*\([^)]*\)([\s\S]{0,300}?)\.eq\s*\(\s*["'`]id["'`]\s*,\s*([^)]+)\)/g)].some((m) => admin.has(m[1]));
    const orm = /\b(?:prisma|db)\.\w+\.(?:findUnique|findFirst|findUniqueOrThrow|update|delete)\s*\(\s*\{\s*where\s*:\s*\{\s*id\b[^{},]*,?\s*\}/.test(code);
    const rest = [...admin].reduce((s, n) => s.replaceAll(n, "client"), code);
    return (supabase2 || orm) && !TIED.test(rest) ? [{ path, file: file3, line: line2 }] : [];
  });
}
function checkRisky(repos) {
  const out = [];
  for (const repo of repos) {
    out.push(...checkFront(repo), ...checkEnv(repo));
    const cross = [], refused = [], html = [];
    for (const f of repo.files) {
      const ext = extname5(f).toLowerCase();
      if (!/^\.(?:[cm]?[jt]sx?|py|vue|svelte|astro)$/.test(ext) || isSample(f) || isTest2(f) || /\.min\.\w+$/.test(f)) continue;
      const body = sourceText(repo, f);
      if (!body) continue;
      const at2 = (line2) => ({ repo: repo.name, file: f, line: line2, kind: "live" });
      if (/cors|Access-Control-Allow/i.test(body)) for (const x of crossSite(body)) (x.sure ? cross : refused).push(at2(x.line));
      if (/dangerouslySetInnerHTML|v-html|\{@html/.test(body)) html.push(...rawHtml(body, ext).map(at2));
    }
    const make = (kind2, item2, sure, matches, change2, next, entries) => {
      if (matches.length) out.push({ id: `${kind2}:${repo.path}:${sure ? "open" : "note"}`, check: "code", item: `${item2} in ${repo.name}`, outcome: sure ? "security" : "notice", action: "review", checked_at: today(), confidence: "low", matches, change: change2, next, ...entries ? { entries } : {} });
    };
    make("cross", "access from other websites", true, cross, "Any website can read answers from this app with the sign-in of a visitor who is also signed in here", "List the addresses that may ask, compare the caller's address with that list, and send back only one from it.");
    make("cross", "access from other websites", false, refused, "Every website is allowed, together with sign-in cookies. Browsers refuse that combination, so nobody gets in, but calls that need it fail", "If other websites need it, list their addresses. Don't send back whatever address asked: that would let every website in.");
    const n = html.length, loose2 = looseRecords(repo), k = loose2.length;
    make("html", "text shown as code", false, html, `${n} place${n > 1 ? "s put" : " puts"} text into a page as HTML, with no sign that it is cleaned first. If a stranger can write that text, they can run code for everyone who sees it`, "See where the text comes from. Your own text is fine. If a visitor can write it, show it as plain text or clean it first, for example with DOMPurify.");
    make("record", "records opened by ID", false, loose2.map((x) => ({ repo: repo.name, file: x.file, line: x.line, kind: "live" })), `${k} API address${k > 1 ? "es take" : " takes"} a record by its ID, with no sign that it has to belong to the person who asks. Someone signed in could try the IDs of others`, "Read each one. It is fine if every signed-in person may see the record. Otherwise also ask for the owner in the query.", loose2.map((x) => x.path).sort());
  }
  return out;
}

// src/sitekeys.ts
var FILES2 = 150;
async function checkKeys({ host: host2, url }, pages, f = fetch) {
  const origin2 = new URL(url).origin, common = { check: "site", item: `website ${host2}`, checked_at: today(), action: "replace" };
  const found = /* @__PURE__ */ new Map(), files = /* @__PURE__ */ new Set();
  const look = (text5, where) => {
    for (const s of liveSecrets(text5)) {
      const x = found.get(s.name) ?? { test: s.test, open: s.open, places: /* @__PURE__ */ new Set() };
      x.places.add(where);
      found.set(s.name, x);
    }
  };
  for (const p of pages) if ("html" in p) {
    look(p.html, `the page ${new URL(p.url).pathname}`);
    for (const s of ownScripts(p.html, p.url)) files.add(s);
  }
  const all2 = [...files];
  let unread2 = Math.max(0, all2.length - FILES2), inARow = 0;
  await mapLimit(all2.slice(0, FILES2), 4, async (file3) => {
    if (inARow >= 4) {
      unread2++;
      return;
    }
    const miss = () => {
      unread2++;
      inARow++;
    };
    try {
      let to = file3;
      for (let hop = 0; hop < 4; hop++) {
        const r = await f(to, { redirect: "manual", signal: AbortSignal.timeout(2e4), headers: { "user-agent": "maxwatch" } });
        if (r.status >= 300 && r.status < 400) {
          const next = new URL(r.headers.get("location") ?? "", to);
          await r.body?.cancel();
          if (next.origin !== origin2) return;
          to = next.href;
          continue;
        }
        if (r.status === 404 || r.status === 410) {
          inARow = 0;
          await r.body?.cancel();
          return;
        }
        if (!r.ok) {
          await r.body?.cancel();
          return miss();
        }
        const { text: text5, whole } = await readText(r);
        inARow = 0;
        look(text5, new URL(file3).pathname);
        if (!whole) unread2++;
        return;
      }
      miss();
    } catch {
      miss();
    }
  });
  const out = [], entries = (want) => [...found].filter(([, x]) => want(x)).map(([name, x]) => {
    const at2 = [...x.places].sort();
    return `${name}, in ${at2[0]}${at2.length > 1 ? ` and ${at2.length - 1} more` : ""}`;
  }).sort();
  const live = entries((x) => !x.test && !x.open), test = entries((x) => x.test), open3 = entries((x) => x.open);
  if (live.length) out.push({
    ...common,
    id: `keys:${host2}`,
    outcome: "security",
    entries: live,
    change: `It hands every visitor ${live.length > 1 ? `${live.length} kinds of secret key` : "a secret key"}`,
    next: "Act as if others have it: make a new one, switch the old one off, and look at what it was used for. Then move the code that needs it to the server. Taking it off the page is not enough. If the page only shows a made-up key, as in a manual, hide this one."
  });
  if (test.length) out.push({
    ...common,
    id: `keys-test:${host2}`,
    outcome: "notice",
    entries: test,
    change: "It hands every visitor a test key. That costs no money, but a live key in the same place would be public too",
    next: "Move the code that needs it to the server before you switch to a live key."
  });
  if (open3.length) out.push({ ...common, action: "review", id: `keys-open:${host2}`, outcome: "notice", entries: open3, change: OPEN_KEY, next: OPEN_NEXT });
  const lost = pages.filter((p) => "failed" in p).length;
  if (unread2 || lost) out.push({ ...common, action: "review", id: `unknown:keys:${host2}`, outcome: "unknown", change: `Not checked for keys: ${[lost && `${lost} of ${pages.length} pages`, unread2 && `${unread2} of ${all2.length} script files`].filter(Boolean).join(" and ")} could not be read in full` });
  return out;
}

// src/sources.ts
import { execFileSync as execFileSync4 } from "node:child_process";
import { existsSync as existsSync12, readdirSync as readdirSync8 } from "node:fs";
import { basename as basename9, join as join18, relative as relative2, sep as sep5 } from "node:path";
function ask2(dir, ...args) {
  try {
    return execFileSync4("git", ["-c", "core.fsmonitor=false", "-C", dir, ...args], { encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } });
  } catch {
    return void 0;
  }
}
function places2(path) {
  const url = (dir) => ask2(dir, "remote", "get-url", "origin")?.trim(), prefix = ask2(path, "rev-parse", "--show-prefix");
  if (prefix !== void 0) return [{ at: "", prefix: prefix.trim().replace(/\/$/, ""), url: url(path) }];
  const out = [];
  const walk = (dir, depth, inner) => {
    let inside4;
    try {
      inside4 = readdirSync8(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const top = depth > 0 && inside4.some((e) => e.name === ".git");
    if (top) out.push({ at: relative2(path, dir).split(sep5).join("/"), prefix: "", url: url(dir), ...inner ? { inner } : {} });
    if (depth < 6) {
      for (const e of inside4) if (e.isDirectory() && !SKIP.has(e.name)) walk(join18(dir, e.name), depth + 1, inner || top);
    }
  };
  walk(path, 0, false);
  return out;
}
async function findSources(paths, get3 = copyOf) {
  const asked = /* @__PURE__ */ new Map();
  const once = (url) => {
    const k = slugOf(url).toLowerCase();
    if (!asked.has(k)) asked.set(k, get3(url));
    return asked.get(k);
  };
  return mapLimit(paths, 6, async (path) => {
    const found = places2(path), parts3 = [], says2 = [], ids = [], first = /* @__PURE__ */ new Map(), uses = [], commits = {};
    let stuck = false;
    for (const p of found) {
      if (p.inner) {
        parts3.push({ at: p.at, here: true, branch: "" });
        says2.push(`${quote(p.at, 60)}: this computer, because it is a separate project inside another one`);
        continue;
      }
      const slug2 = slugOf(p.url), name = p.at ? `${quote(p.at, 60)}: ` : "";
      if (!slug2) {
        says2.push(`${name}this computer, because it has no address on GitHub`);
        continue;
      }
      const same = first.get(slug2.toLowerCase());
      uses.push(slug2);
      const got = await once(p.url);
      commits[slug2.toLowerCase()] = got.ok && !got.value.late ? got.value.commit : "";
      if (!got.ok) {
        stuck = true;
        says2.push(`${name}this computer, because ${got.error}`);
        continue;
      }
      const c = got.value, dir = p.prefix ? join18(c.dir, p.prefix) : c.dir;
      if (same !== void 0) {
        parts3.push({ at: p.at, branch: c.branch });
        says2.push(`${name}the same project as ${quote(same, 60)}, so it is read once`);
        continue;
      }
      if (!existsSync12(dir)) {
        says2.push(`${name}this computer, because GitHub's ${quote(c.branch, 60)} doesn't have this folder`);
        continue;
      }
      first.set(slug2.toLowerCase(), p.at);
      parts3.push({ at: p.at, dir, branch: c.branch });
      ids.push(`${p.at}=${slug2.toLowerCase()}/${p.prefix}`);
      says2.push(`${name}GitHub ${quote(c.branch, 60)} at ${c.commit.slice(0, 7)}${c.late ? `, as read on ${c.at.slice(0, 10)}, because ${c.late}` : ""}`);
    }
    if (!found.length) says2.push("this computer, because it isn't in git");
    else if (found.some((p) => p.at) && uses.length) says2.push("everything else: this computer");
    return { path, parts: parts3, id: ids.length ? `github:${ids.sort().join(",")}` : "computer", ...stuck ? { stuck } : {}, say: says2.join("; "), uses, commits };
  });
}
async function movedOn(paths, known2, head2 = headOf) {
  const urls = new Map(paths.flatMap(places2).flatMap((p) => {
    const slug2 = p.inner ? void 0 : slugOf(p.url);
    return slug2 ? [[slug2.toLowerCase(), p.url]] : [];
  }));
  const said = await mapLimit([...urls], 6, async ([slug2, url]) => {
    const now = await head2(url);
    return !now || known2[slug2] === now ? void 0 : known2[slug2] === "" ? "again" : "new";
  });
  return said.includes("new") ? "new" : said.includes("again") ? "again" : void 0;
}
function onlyHere(source) {
  const files = source.parts.filter((p) => !p.here).flatMap(({ at: at2 }) => {
    const dir = join18(source.path, at2), list5 = (...args) => (ask2(dir, ...args) ?? "").split("\0");
    return [...list5("diff-index", "--relative", "--name-only", "-z", "HEAD"), ...list5("ls-files", "-z", "--others", "--exclude-standard"), ...list5("log", "--relative", "--format=", "--name-only", "-z", "HEAD", "--not", "--remotes=origin")].map((f) => f.trim()).filter((f) => f && shareable(f)).map((f) => at2 ? `${at2}/${f}` : f);
  });
  return files.length ? { path: source.path, name: basename9(source.path), git: !source.parts.some((p) => p.at), files: [...new Set(files)], direct: [], locked: [], names: /* @__PURE__ */ new Set(), problems: [] } : void 0;
}
function onceShared(source) {
  const out = /* @__PURE__ */ new Set();
  for (const { at: at2, branch } of source.parts.filter((p) => !p.here)) {
    const dir = join18(source.path, at2), base = ask2(dir, "merge-base", "HEAD", `refs/remotes/origin/${branch}`)?.trim();
    if (!base) continue;
    for (const f of (ask2(dir, "ls-tree", "-r", "-z", "--name-only", base) ?? "").split("\0").filter((x) => LOCKS.has(basename9(x)))) {
      try {
        for (const p of parseLock(f, ask2(dir, "show", `${base}:./${f}`) ?? "").all) out.add(`${p.ecosystem}:${p.name}@${p.version}`);
      } catch {
      }
    }
  }
  return out;
}

// src/scan.ts
var ORDER = ["security", "changed", "deadline", "affects", "broken", "update", "notice", "wait", "unknown", "ignore"];
var toBaseline = (s, by) => ({ hash: s.hash, label: s.label, version: s.version, powers: s.powers, files: s.files, ...s.does ? { does: tally(s.does()) } : {}, approved_at: (/* @__PURE__ */ new Date()).toISOString(), approved_by: by });
var serious = (f) => Boolean(f.new_behaviour?.some((d) => d.strong));
function sortFindings(fs) {
  return [...fs].sort((a, b) => ORDER.indexOf(a.outcome) - ORDER.indexOf(b.outcome) || (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || (b.rating?.score ?? 0) - (a.rating?.score ?? 0) || Number(serious(b)) - Number(serious(a)) || Number(Boolean(b.new_powers?.length)) - Number(Boolean(a.new_powers?.length)) || a.item.localeCompare(b.item));
}
var hostOf = (site) => {
  try {
    return new URL(site.includes("://") ? site : `https://${site}`).hostname;
  } catch {
    return site;
  }
};
var originOf = (path) => {
  try {
    return execFileSync5("git", ["-c", "core.fsmonitor=false", "-C", path, "remote", "get-url", "origin"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return void 0;
  }
};
async function guarded(name, check2, job) {
  try {
    return await job();
  } catch (e) {
    return [{ id: `unknown:check:${name}`, check: check2, item: name, change: `Not checked: this check stopped with an error (${e.message.slice(0, 120)})`, outcome: "unknown", action: "review", checked_at: today() }];
  }
}
async function lookBack(from, models, see) {
  for (const repo of from.uses) {
    const now = copyDir(repo), ok = await earlierStates(repo, (dir) => {
      const was = [readRepo(from.path, from.parts.map((p) => p.dir === now || p.dir?.startsWith(`${now}/`) ? { ...p, dir: `${dir}${p.dir.slice(now.length)}` } : p))];
      return see([...checkModels(was, models), ...checkSecrets(was), ...checkLogins(was), ...checkRoutes(was), ...checkDatabases(was), ...checkRisky(was), ...checkWorkflows(was)].map((f) => ({ ...f, rating: rate(f, { sites: [], open: /* @__PURE__ */ new Map() }) })));
    });
    if (!ok) return false;
  }
  return true;
}
async function scan(cfg = loadConfig(), save2 = true, find = findSources) {
  const began = (/* @__PURE__ */ new Date()).toISOString(), notes = [], findings = [];
  let models;
  const present = cfg.repos.filter((r) => existsSync13(r));
  for (const r of cfg.repos.filter((x) => !present.includes(x))) findings.push({ id: `unknown:repo:${r}`, check: "package", item: tilde(r), change: "Not checked: the folder is missing", outcome: "unknown", action: "review", checked_at: today(), next: `Stop watching it with: watch remove ${tilde(r)}` });
  const inv = inventory(present), now = snapshot(inv), was = loadBaseline(), firstRun = !was;
  const start2 = Object.fromEntries(now.items.map((s) => [s.key, toBaseline(s, "first run")])), more = adopt(was ?? start2, now.items), base = more ?? was;
  if (more && (was || save2)) saveBaseline(more);
  const old = was ? now.items.filter((s) => s.does && base[s.key]?.hash === s.hash && !base[s.key].does) : [];
  if (old.length && save2) {
    for (const s of old) base[s.key].does = tally(s.does());
    saveBaseline(base);
  }
  if (was) findings.push(...changedSince(base, now.items));
  findings.push(...startingPoint(present, base, now.items));
  for (const p of [...inv.problems, ...now.problems]) findings.push({ id: `unknown:read:${p}`, check: "tooling", item: "your Claude setup", change: `Not checked: ${p}`, outcome: "unknown", action: "review", checked_at: today() });
  const repos = [], mine = [], sources = await find(present);
  for (const r of present) {
    try {
      const from = sources.find((x) => x.path === r), repo = readRepo(r, from.parts), extra = onlyHere(from);
      repos.push(repo);
      if (extra) mine.push(extra);
      if (from.stuck) findings.push({ id: `unknown:source:${r}`, check: "package", item: repo.name, change: `Not checked on GitHub: read from ${from.say}`, outcome: "unknown", action: "review", checked_at: today(), next: "What this computer has can be older or newer than GitHub, so nothing here counts as fixed this time." });
      for (const p of repo.problems) findings.push({ id: `unknown:${r}:${p}`, check: "package", item: repo.name, change: `Not checked: ${p}`, outcome: "unknown", action: "review", checked_at: today() });
    } catch {
      findings.push({ id: `unknown:repo:${r}`, check: "package", item: tilde(r), change: "Not checked: the folder could not be read", outcome: "unknown", action: "review", checked_at: today() });
    }
  }
  const parts3 = await Promise.all([
    guarded("plugins", "tooling", () => checkPlugins(inv, cfg)),
    guarded("MCP servers", "tooling", () => checkMcp(inv, cfg)),
    guarded("skills", "tooling", async () => checkSkills(inv)),
    guarded("AI models", "api", async () => {
      if (!repos.length) return [];
      const list5 = await retirements();
      if (list5.ok) models = list5.value;
      return list5.ok ? checkModels(repos, list5.value) : [{ id: "unknown:models", check: "api", item: "retired AI models", change: `Not checked: ${list5.error}`, outcome: "unknown", action: "review", checked_at: today() }];
    }),
    guarded("vendor changelogs", "api", async () => {
      const r = await checkVendors(repos, cfg.vendors);
      if (r.checked.length) notes.push(`Vendor changelogs read: ${r.checked.join(", ")}. Other APIs you use are not covered; add one with: vendor add.`);
      return r.findings;
    }),
    guarded("command-line tools", "tooling", async () => {
      const r = await checkClis(cfg);
      if (r.checked.length) notes.push(`Command-line tools checked: ${r.checked.join(", ")}.`);
      return r.findings;
    }),
    guarded("remote MCP servers", "tooling", async () => {
      const r = await toolSnapshots(inv), known2 = loadBaseline() ?? {}, fresh = r.items.filter((s) => !known2[s.key]);
      if (fresh.length && save2) {
        saveBaseline({ ...known2, ...Object.fromEntries(fresh.map((s) => [s.key, toBaseline(s, "first run")])) });
        if (!firstRun) notes.push(`${fresh.length} remote MCP server${fresh.length > 1 ? "s'" : "'s"} tools were recorded as the starting point.`);
      }
      if (r.signin.length) notes.push(`These MCP servers need a sign-in, so changes to their tools can't be seen: ${r.signin.map((x) => quote(x, 60)).join(", ")}.`);
      return [...changedSince(known2, r.items.filter((s) => known2[s.key])), ...r.findings];
    }),
    guarded("packages", "package", async () => {
      const r = await checkPackages(repos, cfg);
      notes.push(...r.notes);
      return r.findings;
    }),
    guarded("keys and passwords in code", "code", async () => checkSecrets([...repos, ...mine])),
    guarded("keys left on this computer", "computer", () => checkComputer()),
    guarded("login cookies", "code", async () => checkLogins(repos)),
    guarded("API addresses", "code", async () => checkRoutes(repos)),
    guarded("database rules", "code", async () => checkDatabases(repos)),
    guarded("risky settings and code", "code", async () => [...checkRisky(repos), ...mine.flatMap(checkEnv)]),
    guarded("GitHub Actions", "code", async () => checkWorkflows(repos)),
    guarded("waiting time for new packages", "package", () => checkCooldown(repos)),
    guarded("websites", "site", () => checkSites(cfg.sites, fetch, async (home2) => {
      const pages = await readPages(home2);
      return [...await checkScripts(home2, fetch, pages), ...await checkKeys(home2, pages), ...await checkExposed(home2)];
    })),
    guarded("cloud accounts", "cloud", () => checkClouds(cfg.clouds))
  ]);
  findings.push(...parts3.flat());
  if (findings.some((f) => f.new_behaviour)) notes.push("What a script does was found by reading it, not by running it. A script can hide things, so an empty list doesn't mean that it is safe.");
  notes.push("Connectors you added on claude.ai are not visible on this computer, so they were not checked.");
  if (inv.plugins.some((p) => p.marketplace === "synced")) notes.push("Plugins synced from claude.ai are watched for changes, but their updates can't be held.");
  if (repos.length) notes.push("The checks of your own code look for known patterns in the current files, on GitHub's main branch where a project has one. Files that only this computer has are only searched for keys. They can miss things, and they don't read git history.");
  notes.push("Keys left on this computer were looked for in command history, Claude Code's saved chats and the settings of a few AI tools, not on the whole disk.");
  if (!cfg.sites.length) notes.push("No websites are being watched. Add one of yours with: site add <address>.");
  else notes.push("On your websites, Watch reads up to 20 pages each and their own script files, and asks for a short list of file names. It misses code that other code adds later, code hidden from checks like this one, and files with other names.");
  if (!cfg.clouds.length) notes.push("No cloud accounts are being watched. Add one with: cloud add supabase <project>, or cloud add vercel <team>.");
  if (!repos.length) notes.push("No projects are being watched, so packages, AI models and code were not checked.");
  notes.push(`Looked at ${inv.plugins.length} plugins, ${inv.skills.length} skills, ${inv.mcp.length} MCP servers and ${repos.length} project${repos.length === 1 ? "" : "s"}.`);
  const decisions = loadDecisions(), seen = /* @__PURE__ */ new Set(), once = findings.filter((f) => !seen.has(f.id) && seen.add(f.id));
  const listed2 = byList(once, repos), unique = listed2.findings;
  notePlaces(unique, [...repos, ...mine]);
  notes.push(...listed2.notes);
  const shown2 = unique.filter((f) => f.outcome !== "ignore" && !f.left && !isHidden(f, decisions));
  const open3 = /* @__PURE__ */ new Map();
  await Promise.all(repos.filter((r) => shown2.some((f) => f.outcome === "security" && f.id.startsWith(`secret:${r.path}:`))).map(async (r) => {
    const x = await isOpen(originOf(r.path));
    if (x !== void 0) open3.set(r.path, x);
  }));
  for (const f of shown2) f.rating = rate(f, { sites: cfg.sites.map(hostOf), open: open3 });
  if (cfg.log && loadHistory()?.sent?.ok === false) notes.push(`${quote(loadHistory().sent.say, 300)} (${loadHistory().sent.at.slice(0, 10)})`);
  const hidden2 = unique.filter((f) => f.outcome !== "ignore" && !shown2.includes(f)), said = hidden2.filter((f) => !f.left && decisions[f.id]?.action === "ignore");
  const at2 = (/* @__PURE__ */ new Date()).toISOString();
  try {
    record({ at: at2, began, findings: [...shown2, ...hidden2.map((f) => ({ ...f, rating: rate(f, { sites: cfg.sites.map(hostOf), open: open3 }) }))], hidden: new Set(said.map((f) => f.id)), cfg, repos, sources: sources.map((x) => {
      let had;
      return { path: x.path, id: x.id, commits: x.commits, ...x.stuck ? { stuck: true } : {}, shared: () => had ??= onceShared(x) };
    }) });
    if (models) await settleUnclear(sources.filter((x) => x.uses.length && !x.stuck).map((x) => x.path), (path, see) => lookBack(sources.find((x) => x.path === path), models, see));
  } catch (e) {
    notes.push(`The history of findings could not be saved: ${quote(e.message, 120)}.`);
  }
  const result = { at: at2, findings: sortFindings(shown2), notes, sources: sources.map((x) => ({ project: basename10(x.path), say: x.say })), firstRun, ignored: unique.filter((f) => !f.left && !shown2.includes(f) && !said.includes(f)).length, ...said.length || unique.some((f) => f.left) ? { left: [...unique.filter((f) => f.left), ...said].map(leftOf) } : {} };
  dropCopies(sources.flatMap((x) => x.uses));
  if (save2) {
    saveScan(result);
    savePage(result);
  }
  return result;
}

// src/approve.ts
function refusal(env = process.env, tty = Boolean(process.stdin.isTTY && process.stdout.isTTY)) {
  if (env.CLAUDECODE) return "Only you can approve. Type /maxwatch:approve in Claude Code, which asks you in a form, or run this in your own terminal.";
  return tty ? null : "Only a person can approve. Run this in a terminal window.";
}
function pick2(s, args) {
  if (!s) throw new Error("Nothing has been checked yet. Run a check first.");
  if (!args.length) throw new Error("Say which finding, by its number in the last check.");
  return args.map((a) => {
    const f = /^\d+$/.test(a) ? s.findings[Number(a) - 1] : void 0;
    if (!f) throw new Error(`There is no finding ${a} in the last check.`);
    return f;
  });
}
var claude = (args, cwd) => spawnSync2("claude", args, { cwd, stdio: "inherit", shell: process.platform === "win32" }).status === 0;
var drop2 = (done) => {
  const s = loadScan();
  if (s) saveScan({ ...s, findings: s.findings.map((f) => f.id === done.id ? { ...f, outcome: "ignore", change: "Done", new_powers: [], new_behaviour: void 0, changed_files: [], plugin: void 0, baselineKeys: void 0 } : f) });
};
async function applyPlugin(f, run3 = claude, say2 = console.log) {
  const cfg = loadConfig(), want = f.plugin, market = want.id.slice(want.id.lastIndexOf("@") + 1);
  const repos = cfg.repos.filter((r) => existsSync14(r));
  say2("Checking that the update is still the one you reviewed\u2026");
  const before = inventory(repos), only = { ...before, plugins: before.plugins.filter((p) => p.id === want.id) };
  const again = (await checkPlugins(only, cfg)).find((x) => x.plugin?.id === want.id);
  if (again?.plugin?.hash !== want.hash) {
    say2(again ? "Stopped: the update has changed since the last check. Run a check again and review the new version." : "Stopped: the update could not be confirmed. It may already be installed, or its source could not be reached. Run a check again.");
    return false;
  }
  if (!run3(["plugin", "marketplace", "update", market])) {
    say2("Stopped: Claude Code could not refresh the marketplace. Nothing was updated.");
    return false;
  }
  let ok = true;
  for (const i of want.installs) {
    if (i.projectPath && !existsSync14(i.projectPath)) {
      say2(`Skipped ${tilde(i.projectPath)}: the folder is missing.`);
      ok = false;
      continue;
    }
    if (!run3(["plugin", "update", want.id, "--scope", i.scope], i.projectPath)) {
      say2(`Claude Code could not update it at ${i.scope} scope.`);
      ok = false;
    }
  }
  const items = snapshot(inventory(repos)).items, base = loadBaseline() ?? {};
  for (const i of want.installs) {
    const s = items.find((x) => x.key === `plugin:${want.id}:${i.scope}${i.projectPath ? `:${i.projectPath}` : ""}`);
    if (s?.hash === want.hash) base[s.key] = toBaseline(s, "you");
    else {
      ok = false;
      say2(s ? `Warning: what is installed at ${i.scope} scope is not what you reviewed. The next check will list the difference.` : `The ${i.scope} install could not be confirmed.`);
    }
  }
  saveBaseline(base);
  return ok;
}
async function accept(f, tools = toolSnapshots) {
  if (f.scripts) {
    const start2 = f.id.startsWith("scripts-start:"), key3 = f.baselineKeys[0];
    allow(key3.slice("scripts:".length), f.scripts, start2 ? "you" : loadBaseline()?.[key3]?.approved_by ?? "you");
    return null;
  }
  const inv = inventory(loadConfig().repos.filter((r) => existsSync14(r))), keys = f.baselineKeys ?? [], remote = new Set(keys.filter((k) => k.startsWith("tools:")));
  const items = [...snapshot(inv).items, ...remote.size ? (await tools(inv, remote)).items : []], now = keys.map((k) => items.find((x) => x.key === k));
  if (now.some((s, i) => !s || f.seen && s.hash !== f.seen[keys[i]])) return "Stopped: it has changed again, or can't be read now. Run a check again and review the new state.";
  const base = loadBaseline() ?? {};
  for (const s of now) base[s.key] = toBaseline(s, "you");
  saveBaseline(base);
  return null;
}
async function approve(args) {
  const no = refusal();
  if (no) {
    console.error(no);
    return 2;
  }
  const chosen = pick2(loadScan(), args), rl = createInterface({ input: process.stdin, output: process.stdout });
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
          drop2(f);
        } else failed++;
      } else if (f.baselineKeys) {
        if ((await rl.question("Type yes to accept what is there now, or press Enter to skip: ")).trim().toLowerCase() !== "yes") {
          console.log("Skipped.");
          continue;
        }
        const left = await accept(f);
        if (left) {
          console.log(left);
          failed++;
        } else {
          drop2(f);
          console.log("Accepted.");
        }
      } else console.log("Watch can't make this change itself. In Claude Code, run /maxwatch:fix with its number.");
    }
  } finally {
    rl.close();
  }
  return failed ? 1 : 0;
}
function hideFinding(f, days) {
  if (needsPlaces(f)) return `Not hidden: ${f.item}. The last report is from an older version, which didn't note the exact places. Run a check first, then use the new number.`;
  const d = loadDecisions();
  d[f.id] = { action: days ? "snooze" : "ignore", fingerprint: fingerprint(f), at: (/* @__PURE__ */ new Date()).toISOString(), until: days ? new Date(Date.now() + days * 864e5).toISOString() : void 0, ...f.places ? { places: f.places } : {} };
  saveDecisions(d);
  return days ? `Hidden for ${days} days: ${f.item}. It still counts as open, and comes back earlier if something about it changes.` : `Not a problem: ${f.item}. It no longer counts, and comes back if something about it changes.`;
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
  for (const f of pick2(loadScan(), action === "snooze" ? args.slice(0, 1) : args)) console.log(hideFinding(f, days));
  return 0;
}

// src/log.ts
import { randomBytes as randomBytes2 } from "node:crypto";
import { existsSync as existsSync15, readFileSync as readFileSync10, writeFileSync as writeFileSync7 } from "node:fs";
import { hostname } from "node:os";
var MARK2 = "<!-- Written by MaxWatch. Changes made by hand are lost. -->";
var OLD_MARK = MARK2.replace("MaxWatch", "MAXME Watch");
var REPO = /^[\w][\w.-]*\/[\w.-]+$/;
var title = (b) => BANDS.find((x) => x.band === b).title;
var day = (at2) => at2.slice(0, 10);
var table2 = (head2, rows, right = 1) => [`| ${head2.join(" | ")} |`, `| ${head2.map((_, i) => i >= right ? "---:" : "---").join(" | ")} |`, ...rows.map((r) => `| ${r.join(" | ")} |`)];
var sorted = (h) => {
  const watched2 = Object.entries(h.problems).filter(([, p]) => p.how !== "unwatched"), all2 = watched2.filter(([, p]) => !p.hidden);
  return { all: all2, open: all2.filter(([, p]) => !p.gone), out: watched2.filter(([, p]) => p.hidden), fixed: all2.filter(([, p]) => p.how === "fixed"), unclear: all2.filter(([, p]) => p.how === "unclear") };
};
var count = (of) => Object.fromEntries(KINDS2.flatMap(([k]) => {
  const mine = of.filter(([, p]) => p.kind === k);
  return mine.length ? [[k, Object.fromEntries(BANDS.flatMap((b) => {
    const n = mine.filter(([, p]) => p.level === b.band).length;
    return n ? [[b.band, n]] : [];
  }))]] : [];
}));
function partOf2(h) {
  const s = sorted(h), later = s.all.filter(([, p]) => p.first !== h.since), at2 = (of, m) => of.filter((x) => x.startsWith(m)).length, found = s.all.map(([, p]) => p.first), fixed = s.fixed.map(([, p]) => p.gone);
  const months = [...new Set([...found, ...fixed].map((x) => x.slice(0, 7)))].sort();
  return { format: 2, since: day(h.since), ...h.checked ? { checked: h.checked.at.slice(0, 16) } : {}, open: count(s.open), fixed: count(s.fixed), unclear: count(s.unclear), ...s.out.length ? { out: s.out.length } : {}, pulls: s.fixed.filter(([k]) => fixedBy(h, k)).length, start: s.all.length - later.length, months: Object.fromEntries(months.map((m) => [m, { found: at2(found, m), fixed: at2(fixed, m) }])) };
}
function readPart(text5) {
  let j;
  try {
    j = JSON.parse(text5);
  } catch {
    return void 0;
  }
  if (!isObject(j) || j.format !== 2 || typeof j.since !== "string" || !/^\d{4}-\d\d-\d\d$/.test(j.since)) return void 0;
  const n = (x) => typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : 0, o = (x) => isObject(x) ? x : {};
  const counts = (x) => Object.fromEntries(KINDS2.map(([k]) => [k, Object.fromEntries(BANDS.map((b) => [b.band, n(o(o(x)[k])[b.band])]))]));
  const out = n(j.out) + Object.values(counts(j.hidden)).flatMap((x) => Object.values(x)).reduce((a, b) => a + b, 0);
  return { format: 2, since: j.since, ...typeof j.checked === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(j.checked) && !Number.isNaN(Date.parse(`${j.checked}Z`)) ? { checked: j.checked } : {}, open: counts(j.open), fixed: counts(j.fixed), unclear: counts(j.unclear), ...out ? { out } : {}, pulls: n(j.pulls), start: n(j.start), months: Object.fromEntries(Object.entries(o(j.months)).filter(([m]) => /^\d{4}-\d\d$/.test(m)).map(([m, x]) => [m, { found: n(o(x).found), fixed: n(o(x).fixed) }])) };
}
var share = (fixed, found) => !found ? 0 : fixed === found ? 100 : Math.min(99, Math.max(fixed ? 1 : 0, Math.round(100 * fixed / found)));
var bar = (percent) => {
  const n = percent === 100 ? 10 : Math.min(9, Math.max(percent ? 1 : 0, Math.round(percent / 10)));
  return `\`${"\u2588".repeat(n)}${"\u2591".repeat(10 - n)}\`&nbsp;${percent}%`;
};
var headline = (found, fixed, open3, unclear) => `${found} found, ${fixed} fixed (${share(fixed, found)}%), ${open3} open${unclear ? `, ${unclear} unclear` : ""}`;
var MEANS = {
  package: "Code from others, in a version with a known security problem",
  key: "Passwords and keys in code, chats or settings, and files that anyone could open",
  code: "Places in our own code that a stranger might misuse",
  web: "Missing protections on websites, and open settings in cloud accounts",
  old: "Packages, AI models and services that are no longer supported, or stop soon",
  setup: "Plugins, skills and tools that Claude uses"
};
function when(at2, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short" }).formatToParts(new Date(at2)).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${p.dayPeriod} ${p.timeZoneName}`;
}
var timeless = (page2) => page2.replace(/^Last updated: .*$/m, "");
function logPage(parts3, timeZone) {
  const STATES2 = ["open", "fixed", "unclear"], sum = (of) => parts3.reduce((n, p) => n + (of(p) ?? 0), 0);
  const tally2 = (kinds, bands) => {
    const [open3, fixed, unclear] = STATES2.map((s) => sum((p) => kinds.reduce((n, k) => n + bands.reduce((m, b) => m + (p[s][k]?.[b] ?? 0), 0), 0)));
    return { open: open3, fixed, unclear, found: open3 + fixed + unclear };
  };
  const every = KINDS2.map(([k]) => k), levels = BANDS.map((b) => b.band), all2 = tally2(every, levels), pulls = sum((p) => p.pulls), first = sum((p) => p.start), other = all2.unclear > 0, left = sum((p) => p.out);
  const line2 = (name, t) => [name, t.found, t.fixed, t.open, ...other ? [t.unclear] : [], bar(share(t.fixed, t.found))], shares = (name, rows) => {
    const some = rows.filter((r) => r.t.found), head2 = [name, "Found", "Fixed", "Open", ...other ? ["Unclear"] : [], "Share fixed"];
    return [`| ${head2.join(" | ")} |`, `| --- | ${head2.slice(1, -1).map(() => "---:").join(" | ")} | :--- |`, ...[...some.map((r) => line2(r.name, r.t)), ...some.length > 1 ? [line2("**All**", all2)] : []].map((r) => `| ${r.join(" | ")} |`)];
  };
  const checks = parts3.flatMap((p) => p.checked ? [`${p.checked}Z`] : []).sort().reverse(), times = checks.map((c) => when(c, timeZone)), since = parts3.map((p) => p.since).sort()[0];
  const more = [...all2.unclear ? [`${all2.unclear} of them went away without a clear fix and ${all2.unclear === 1 ? "isn't" : "aren't"} counted as fixed.`] : []];
  const out = [MARK2, ...checks.length ? [`<!-- Checked: ${checks.join(" ")} -->`] : [], "# MaxWatch log", "", "## Total numbers", "", ...table2(["Found", "Fixed", "Open"], [[all2.found, all2.found ? `${all2.fixed} (${share(all2.fixed, all2.found)}%)` : 0, all2.open]], 0)];
  out.push("", [...more, ...since ? [`Counted since ${when(`${since}T00:00Z`, "UTC").split(",")[0]}.`] : []].join(" "));
  if (left) out.push("", `Left out of all numbers: ${left} that a person looked at and said ${left === 1 ? "is" : "are"} no problem. ${left === 1 ? "It counts" : "One counts"} again if something about it changes.`);
  if (times.length) out.push("", `Last updated: ${times[0]}${times.length > 1 ? `. Last checks of the other computers: ${times.slice(1).join("; ")}` : ""}`);
  const about2 = [...pulls ? ["", `${pulls} of ${all2.fixed} fixes came from pull requests that Watch prepared.`] : [], ...parts3.length > 1 ? ["", `The numbers of ${parts3.length} computers together. A project that is on more than one of them counts each time.`] : []];
  if (!all2.found) return [...out, ...about2, "", "Nothing was found yet."].join("\n") + "\n";
  out.push("", "## By category", "", ...shares("Category", KINDS2.map(([k, t]) => ({ name: `**${t}**<br>${MEANS[k]}`, t: tally2([k], levels) })).sort((a, b) => b.t.found - a.t.found)));
  if (other) out.push("", "Unclear: gone without a clear fix.");
  out.push("", "## By level", "", "How soon to look at a problem.", "", ...shares("Level", BANDS.map((b) => ({ name: b.title, t: tally2(every, [b.band]) }))));
  out.push(...about2);
  const months = [...new Set(parts3.flatMap((p) => Object.keys(p.months)))].sort().reverse();
  out.push("", "## By month", "", ...table2(["Month", "Found", "Fixed"], [...months.map((m) => [m, sum((p) => p.months[m]?.found), sum((p) => p.months[m]?.fixed)])]));
  const notes = [...first ? [`The first check found ${first} of them.`] : [], ...months.some((m) => sum((p) => p.months[m]?.fixed) > sum((p) => p.months[m]?.found)) ? ["A month can have more fixed than found, because problems found earlier were fixed in it."] : []];
  if (notes.length) out.push("", notes.join(" "));
  out.push("", "---", "", "This page holds overall numbers only. Where a problem is stays on the computer that found it.", "", "A level isn't proof that something can be attacked, and a short list doesn't mean safe. Several old versions of one package in a project count as one problem, so the numbers can be lower than in Watch's report.");
  return out.join("\n") + "\n";
}
function details(h) {
  const s = sorted(h), what = (p) => `${quote(p.project, 80)}: ${quote([p.what, ...p.versions ? [p.versions.join(", ")] : []].join(" "), 140)}`;
  const open3 = [...s.open].sort(([, a], [, b]) => b.score - a.score || a.project.localeCompare(b.project) || a.what.localeCompare(b.what)), fixed = [...s.fixed].sort(([, a], [, b]) => b.gone.localeCompare(a.gone) || b.score - a.score || a.project.localeCompare(b.project));
  return [`${headline(s.all.length, fixed.length, open3.length, s.unclear.length)} since ${day(h.since)}. This list stays on your computer.`, "", "Open", ...open3.length ? open3.map(([, p]) => `  ${title(p.level)} ${Math.round(p.score)}  ${what(p)}, since ${day(p.first)}`) : ["  Nothing"], "", "Fixed", ...fixed.length ? fixed.map(([k, p]) => {
    const pull = fixedBy(h, k);
    return `  ${day(p.gone)}  ${title(p.level)}  ${what(p)}${pull ? `, by ${pull.url}${pull.alone ? " (automatic)" : ""}` : ""}`;
  }) : ["  Nothing yet"], ...s.out.length ? ["", "No problem, as a person said, so in none of these numbers", ...s.out.map(([, p]) => `  ${title(p.level)}  ${what(p)}`)] : []].join("\n") + "\n";
}
function totals(h) {
  const fixed = Object.entries(h.problems).filter(([, p]) => p.how === "fixed" && !p.hidden), pulls = fixed.filter(([k]) => fixedBy(h, k)).length, last = fixed.map(([, p]) => p.gone).sort().at(-1);
  if (!fixed.length) return "Nothing that Watch found has been fixed yet.\n";
  const rows = KINDS2.map(([k, t]) => ({ t, of: fixed.filter(([, p]) => p.kind === k) })).filter((x) => x.of.length), counts = (of) => BANDS.map((b) => of.filter(([, p]) => p.level === b.band).length);
  return [...table2(["Found and fixed", ...BANDS.map((b) => b.title), "All"], [...rows.map(({ t, of }) => [t, ...counts(of), of.length]), ...rows.length > 1 ? [["**All**", ...counts(fixed), fixed.length]] : []]), "", `From ${day(h.since)} to ${day(last)}.${pulls ? ` ${pulls} of ${fixed.length} came from pull requests that Watch prepared.` : ""}`].join("\n") + "\n";
}
var FROM3 = "<!-- watch totals start -->";
var TO = "<!-- watch totals end -->";
function putTotals(path, text5) {
  if (!existsSync15(path)) return stop(`There is no ${path}.`);
  const s = readFileSync10(path, "utf8"), a = s.indexOf(FROM3), b = s.indexOf(TO);
  if (a < 0 || b < a) return stop(`Put these two lines where the table should go, then try again:
${FROM3}
${TO}`);
  const now = `${s.slice(0, a + FROM3.length)}

${text5}
${s.slice(b)}`;
  if (now === s) return "Nothing changed.";
  writeFileSync7(path, now);
  return `Updated ${path}. Look at it before you share it.`;
}
function api(go, args, input) {
  const r = go("gh", ["api", ...args], stateDir(), input);
  if (r.missing) return stop("GitHub's command-line tool, gh, is not installed.");
  if (r.code === 0) return r.out;
  const said = `${r.out}
${r.err ?? ""}`;
  return /HTTP 404/.test(said) ? null : stop(`GitHub did not answer as expected: ${quote(said.trim().split("\n").pop(), 160)}`);
}
function get2(go, repo, path) {
  const out = api(go, [`repos/${repo}/contents/${path}`]);
  if (out === null) return null;
  let j;
  try {
    j = JSON.parse(out);
  } catch {
  }
  return isObject(j) && typeof j.content === "string" && typeof j.sha === "string" && j.encoding === "base64" ? { text: Buffer.from(j.content, "base64").toString("utf8"), sha: j.sha } : stop(`Could not read ${path} in ${repo}.`);
}
function unsafe(go, repo) {
  if (!REPO.test(repo)) return "Give the repository as owner/name.";
  const out = api(go, [`repos/${repo}`, "--jq", ".private"]);
  if (out === null) return `There is no ${repo} on GitHub, or you can't see it. Create it first, private and empty.`;
  if (out.trim().split("\n").pop() !== "true") return `${repo} is not private. The log says how many problems aren't fixed yet, so Watch doesn't write it there.`;
  const front = get2(go, repo, "README.md");
  return front && ![MARK2, OLD_MARK].some((m) => front.text.startsWith(m)) ? `${repo} already has a README that isn't Watch's. Use an empty repository, so that nothing of yours is replaced.` : null;
}
function logWaits(now = Date.now()) {
  const h = loadHistory(), old = (at2) => now - Date.parse(at2) > 6e5;
  if (!loadConfig().log || !h?.checked) return false;
  return h.sent?.ok ? h.sent.at < h.checked.at && old(h.checked.at) : old(h.sent?.at ?? h.checked.at);
}
function sendLog(go) {
  const cfg = loadConfig(), had = loadHistory();
  if (!cfg.log || !had) return void 0;
  const { repo, name } = cfg.log, save2 = saveSettled(had, go), h = save2({ code: had.code ?? randomBytes2(4).toString("hex") }), done = (ok, say2) => {
    save2({ sent: { at: (/* @__PURE__ */ new Date()).toISOString(), ok, say: say2 } });
    return say2;
  };
  try {
    const no = unsafe(go, repo);
    if (no) return done(false, `The private log was not updated. ${no}`);
    const own2 = `${h.code}.json`, mine = partOf2(h), list5 = (api(go, [`repos/${repo}/contents/computers`, "--jq", ".[].name"]) ?? "").split("\n").filter((n) => /^[\w.-]+\.json$/.test(n) && n !== own2), parts3 = [mine], left = [], old = [];
    for (const x of list5) {
      const path = `computers/${x}`, there = get2(go, repo, path), p = readPart(there?.text ?? "");
      if (p) parts3.push(p);
      else if (there && x === `${name}.json` && named(there.text)) old.push({ path, sha: there.sha });
      else left.push(x);
    }
    let wrote = false;
    for (const [path, now] of [[`computers/${own2}`, JSON.stringify(mine, null, 1) + "\n"], ["README.md", logPage(parts3)]]) {
      const was = get2(go, repo, path);
      if (was && timeless(was.text) === timeless(now)) continue;
      api(go, ["--method", "PUT", `repos/${repo}/contents/${path}`, "--input", "-", "--silent"], JSON.stringify({ message: MESSAGE, content: Buffer.from(now).toString("base64"), ...was ? { sha: was.sha } : {} })) ?? stop(`Watch may not write to ${repo}.`);
      wrote = true;
    }
    for (const { path, sha: sha2 } of old) {
      api(go, ["--method", "DELETE", `repos/${repo}/contents/${path}`, "--input", "-", "--silent"], JSON.stringify({ message: MESSAGE, sha: sha2 })) ?? stop(`Watch may not delete ${path} in ${repo}.`);
      wrote = true;
    }
    return done(true, [`${wrote ? "Updated the private log" : "The private log is up to date"}: https://github.com/${repo}`, ...old.length ? ["It holds overall numbers only from now on. Names from before are still in the repository's git history."] : [], ...left.length ? [`Not counted, and maybe with names in it: ${left.map((x) => `computers/${x}`).join(", ")}. Update Watch on that computer, or delete the file.`] : []].join(" "));
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    return done(false, `The private log was not updated. ${e.message}`);
  }
}
var MESSAGE = "Update the Watch log";
var named = (text5) => {
  try {
    const j = JSON.parse(text5);
    return isObject(j) && typeof j.computer === "string" && Array.isArray(j.problems);
  } catch {
    return false;
  }
};
var logName = () => slug(hostname().replace(/\.(?:local|lan|home)$/, "")) || "computer";

// src/serve.ts
import { createInterface as createInterface2 } from "node:readline";

// src/forms.ts
import { spawnSync as spawnSync3 } from "node:child_process";
import { resolve as resolve3 } from "node:path";
var LIMIT5 = 3500;
var PER_FORM = 10;
var LATER = "Decide later";
var INSTALL = "Install this update";
var ACCEPT = "Accept what is there now";
var HIDE = "Not a problem: hide until it changes";
var SNOOZE = "Hide for 14 days, still open";
var ONE_BY_ONE = "Choose one by one";
var NOTHING = "Nothing";
var READ_ON = "Read on";
var STOP = "Stop here";
var choice = (title2, options2) => ({ type: "string", title: title2, enum: options2, default: options2[0] });
var must = (title2, options2) => ({ type: "string", title: title2, enum: options2 });
var CutOff = class extends Error {
};
var showsWhole = (message, terminal) => !terminal || message.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 76)), 0) <= 3;
var inTerminalVersion = (env = process.env) => (env.CLAUDE_CODE_ENTRYPOINT ?? "cli") === "cli";
var line = (args) => `node "${resolve3(process.argv[1] ?? "watch.mjs")}" ${args}`.trimEnd();
var canApprove = (f) => f.outcome !== "ignore" && Boolean(f.plugin || f.baselineKeys);
var many2 = (n, what) => `${n} ${what}${n === 1 ? "" : "s"}`;
var looksRisky = (f) => canApprove(f) && Boolean(f.new_behaviour?.some((d) => d.strong));
var KINDS4 = [
  { title: "Look at the scripts first", has: looksRisky, all: null },
  { title: "Can run or act by themselves", has: (f) => !f.plugin && canApprove(f) && Boolean(f.new_powers?.some((p) => ["hook", "script", "permission"].includes(p.type) || p.type === "network" && f.baselineKeys?.some((k) => k.startsWith("settings:")))), all: (n) => `Accept ${n === 1 ? "it" : `all ${n}`}` },
  { title: "MCP servers", has: (f) => !f.plugin && canApprove(f) && Boolean(f.new_powers?.some((p) => p.type === "mcp")), all: (n) => `Accept ${n === 1 ? "it" : `all ${n}`}` },
  { title: "Other changes", has: (f) => !f.plugin && canApprove(f), all: (n) => `Accept ${n === 1 ? "it" : `all ${n}`}` },
  { title: "Updates", has: (f) => canApprove(f) && f.outcome !== "wait", all: (n) => `Install ${many2(n, "update")}` },
  { title: "Very new versions", has: (f) => canApprove(f), all: null },
  { title: "Watch can't change these itself", has: () => true, all: null }
];
function group(items, limit = LIMIT5, most = PER_FORM) {
  const out = [];
  let size = 0;
  for (const i of items) {
    if (!out.length || out.at(-1).length === most || size + i.text.length + 2 > limit) {
      out.push([]);
      size = 0;
    }
    out.at(-1).push(i);
    size += i.text.length + 2;
  }
  return out;
}
function parts2(text5, limit = LIMIT5) {
  const out = [];
  for (let rest = text5; rest; ) {
    const at2 = rest.length > limit ? Math.max(rest.lastIndexOf("\n", limit), rest.lastIndexOf("; ", limit)) : -1, cut2 = rest.length <= limit ? rest.length : at2 > limit / 2 ? at2 + 1 : limit;
    out.push(rest.slice(0, cut2));
    rest = rest.slice(cut2);
  }
  return out;
}
var about = (f, n) => describe(f, n, true).replaceAll("**", "") + (f.plugin && f.outcome === "wait" ? `
   - This version is less than ${loadConfig().waitDays} days old. Waiting gives others time to find problems` : "") + (canApprove(f) ? "" : "\n   - Watch can't make this change itself. /maxwatch:fix with its number can prepare it");
var options = (f) => [...f.plugin ? [INSTALL] : f.baselineKeys ? [ACCEPT] : [], HIDE, SNOOZE, LATER];
function quietly(said) {
  return (args, cwd) => {
    const r = spawnSync3("claude", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 3e5, shell: process.platform === "win32" });
    if (r.status !== 0) said.push(r.error ? `Could not run claude: ${quote(r.error.message, 200)}` : quote(r.stderr || r.stdout, 300));
    return r.status === 0;
  };
}
async function approveInForms(args, ask3, install2 = applyPlugin, take = accept) {
  const scan2 = loadScan(), numbers = args.length ? [...new Set(args)] : (scan2?.findings ?? []).flatMap((f, i) => canApprove(f) ? [String(i + 1)] : []);
  if (!args.length && scan2 && !numbers.length) return "Nothing in the last check waits for your approval.";
  const items = (numbers.length ? pick2(scan2, numbers) : pick2(scan2, [])).map((f, i) => ({ n: Number(numbers[i]), f, text: about(f, Number(numbers[i])) }));
  const said = [], missing2 = [];
  let done = 0, left = items.length, closed = false;
  const act = async ({ n, f }, a) => {
    if (a === LATER) return;
    if (a === void 0) {
      missing2.push(n);
      return;
    }
    if (!options(f).includes(a)) {
      said.push(`${n}. ${quote(f.item, 100)}: not done. The form sent an answer that Watch doesn't know. Please report this.`);
      return;
    }
    if (a === HIDE || a === SNOOZE) {
      said.push(`${n}. ${hideFinding(f, a === HIDE ? 0 : 14)}`);
      left--;
      done++;
      return;
    }
    const why = [];
    let ok = false;
    try {
      if (a === INSTALL) ok = await install2(f, quietly(why), (s) => {
        if (!s.endsWith("\u2026")) why.push(s);
      });
      else {
        const no = await take(f);
        if (no) why.push(no);
        ok = !no;
      }
    } catch (e) {
      why.push(e.message);
    }
    said.push(`${n}. ${quote(f.item, 100)}: ${ok ? a === INSTALL ? "updated. Restart Claude Code, or run /reload-plugins, to load it." : "accepted." : `not done. ${why.join(" ")}`}`);
    if (ok) {
      drop2(f);
      left--;
      done++;
    }
  };
  const show2 = async (text5, fields) => {
    const all2 = parts2(text5);
    for (const [p, part] of all2.slice(0, -1).entries()) if ((await ask3(`${part}

(Part ${p + 1} of ${all2.length})`, { go: choice("Next", [READ_ON, STOP]) }))?.go !== READ_ON) return null;
    return ask3(all2.at(-1), fields);
  };
  let single = items;
  if (items.length > 1) {
    const kinds = KINDS4.map((k) => ({ ...k, items: [] }));
    for (const i of items) kinds.find((k) => k.has(i.f)).items.push(i);
    const some = kinds.filter((k) => k.items.length);
    const a = await show2(
      `Pick a choice in each list, then submit. "${ONE_BY_ONE}" shows everything about each finding.

${some.map((k) => `${k.title}:
${k.items.map((i) => brief(i.f, i.n)).join("\n")}`).join("\n\n")}`,
      Object.fromEntries(some.map((k, x) => [`k${x + 1}`, must(`${k.title}: ${k.items.map((i) => i.n).join(", ")}`, [...k.all ? [k.all(k.items.length)] : [], ONE_BY_ONE, LATER])]))
    );
    single = [];
    if (!a) closed = true;
    else for (const [x, k] of some.entries()) {
      const chose = a[`k${x + 1}`];
      if (chose === ONE_BY_ONE) single.push(...k.items);
      else for (const i of k.items) await act(i, k.all && chose === k.all(k.items.length) ? i.f.plugin ? INSTALL : ACCEPT : chose);
    }
  }
  const groups = group(single);
  for (const [g, some] of groups.entries()) {
    const a = await show2(`${groups.length > 1 ? `Form ${g + 1} of ${groups.length}. ` : ""}Pick a choice in each list, then submit.

${some.map((i) => i.text).join("\n\n")}`, Object.fromEntries(some.map((i) => [`f${i.n}`, must(`${i.n}. ${quote(i.f.item, 60)}`, options(i.f))])));
    if (!a) {
      closed = true;
      break;
    }
    for (const i of some) await act(i, a[`f${i.n}`]);
  }
  if (missing2.length) said.push(`Nothing changed for ${missing2.join(", ")}, because no choice came back. Pick one in each list before you submit. If you did, it was lost: please report this.`);
  if (!said.length && !closed) return `Nothing was approved: you chose "${LATER}" everywhere. To go on: /maxwatch:approve`;
  if (!said.length) return `Nothing was changed, because the form was closed. If you didn't see a form, paste this line in a terminal instead:
${line(`approve ${numbers.join(" ")}`)}`;
  return [`${done} done, ${left} left.${left ? " To go on: /maxwatch:approve" : ""}`, ...said].join("\n");
}
async function stopInForm(ask3) {
  const c = loadConfig();
  const all2 = new Map([
    ...c.daily ? [["The daily check", () => {
      c.daily = false;
    }]] : [],
    ...c.repos.map((r) => [`Project: ${tilde(r)}`, () => {
      c.repos = c.repos.filter((x) => x !== r);
      c.auto = c.auto?.filter((x) => x !== r);
    }]),
    ...(c.auto ?? []).map((r) => [`Automatic pull requests: ${tilde(r)}`, () => {
      c.auto = c.auto.filter((x) => x !== r);
    }]),
    ...c.log ? [[`The private log: ${c.log.repo}`, () => {
      delete c.log;
    }]] : [],
    ...c.sites.map((s) => [`Website: ${s}`, () => {
      c.sites = c.sites.filter((x) => x !== s);
    }]),
    ...c.clouds.map((x) => [`Cloud: ${cloudName(x)} (${x.id})`, () => {
      c.clouds = c.clouds.filter((y) => y !== x);
    }]),
    ...c.vendors.map((v) => [`Changelog: ${v.name}`, () => {
      c.vendors = c.vendors.filter((x) => x.name !== v.name);
    }]),
    ...Object.keys(c.tools).map((t) => [`Tool: ${t}`, () => {
      delete c.tools[t];
    }])
  ]);
  if (!all2.size) return "There is nothing to stop: the daily check is off, and you added nothing.";
  const a = await ask3("What should Watch stop checking?", { what: choice("Stop", [NOTHING, ...all2.keys()]) }), stop2 = all2.get(a?.what ?? "");
  if (!stop2) return a ? "Nothing was changed." : `Nothing was changed. If you didn't see a form, these do the same in a terminal:
${line("daily off")}
${line("remove <folder>")}`;
  stop2();
  saveConfig(c);
  return `Stopped: ${a.what}`;
}
async function autoInForm(ask3, why = unfit) {
  const c = loadConfig(), off = c.repos.filter((r) => !(c.auto ?? []).includes(r)), not = off.flatMap((r) => {
    const w = why(r);
    return w ? [[r, w]] : [];
  }), all2 = new Map(off.filter((r) => !not.some(([x]) => x === r)).map((r) => [tilde(r), r]));
  const others = not.length ? `
Not offered:
${not.map(([r, w]) => `- ${tilde(r)}: ${w}`).join("\n")}` : "";
  if (!all2.size) return not.length ? `There is no project where Watch can do this.${others}` : c.repos.length ? "Automatic pull requests are on for every project you watch. To turn them off: /maxwatch:stop" : "No project is watched yet. Add one first: /maxwatch:check <folder>";
  const a = await ask3("In which project may Watch open pull requests by itself? It takes small package updates only, tests them on this computer in a copy of the project, and never merges.", { what: choice("Project", [NOTHING, ...all2.keys()]) }), p = all2.get(a?.what ?? "");
  if (!p) return a ? `Nothing was changed.${others}` : `Nothing was changed. If you didn't see a form, this does the same in a terminal:
${line("fix auto on <folder>")}`;
  saveConfig({ ...c, auto: [...c.auto ?? [], p] });
  return `Automatic pull requests are on for ${tilde(p)}. ${c.daily ? "The next daily check starts with it." : "The daily check is off, so they are only made when you ask Claude to run them after a check."} To turn them off: /maxwatch:stop${others}`;
}
async function logInForm(repo, ask3, tools = {}) {
  if (!repo) return "Which repository? Create an empty private one on GitHub, then type: /maxwatch:approve log <owner/name>";
  const no = (tools.check ?? ((r) => unsafe(run, r)))(repo);
  if (no) return no;
  const yes = `Yes, to ${repo}`, a = await ask3(`May Watch write its log to ${repo} after each check? It holds overall numbers only: how many problems are open and fixed, by type and level. No names of projects, packages or anything else. Everyone with access to it can read it.`, { what: choice("Private log", [NOTHING, yes]) });
  if (a?.what !== yes) return a ? "Nothing was changed." : `Nothing was changed. If you didn't see a form, this does the same in a terminal:
${line(`log on ${repo}`)}`;
  const c = loadConfig();
  saveConfig({ ...c, log: { repo, name: c.log?.name ?? logName() } });
  return `The private log is on. ${loadHistory() ? (tools.send ?? (() => sendLog(run)))() : "It starts with the next check."} To turn it off: /maxwatch:stop`;
}
async function runForPerson(action, args, ask3) {
  const numbers = args.split(/[\s,]+/).filter(Boolean);
  try {
    return action === "stop" ? await stopInForm(ask3) : numbers[0] === "auto" ? await autoInForm(ask3) : numbers[0] === "log" ? await logInForm(numbers[1], ask3) : await approveInForms(numbers, ask3);
  } catch (e) {
    if (!(e instanceof CutOff)) return e.message;
    return `The terminal version of Claude Code cuts off a form this long, so you weren't asked. The Claude app shows it whole. Here, paste this line in a terminal:
${line(`approve ${numbers.length ? numbers.join(" ") : (loadScan()?.findings ?? []).flatMap((f, i) => canApprove(f) ? [i + 1] : []).join(" ")}`)}`;
  }
}

// src/serve.ts
var TOOL = { name: "user_form", description: "Opens a form for the user. Only for the commands that the user types: /maxwatch:approve and /maxwatch:stop. It is blocked for agents.", inputSchema: { type: "object", properties: { action: { type: "string", enum: ["approve", "stop"] }, args: { type: "string" } }, required: ["action"] } };
function answerForHook(outcome) {
  const additionalContext = `MaxWatch has dealt with the command that the user typed. Nothing is left to do. This is the outcome to pass on:
<maxwatch-answer>
${outcome.replaceAll("</maxwatch-answer", "< /maxwatch-answer")}
</maxwatch-answer>`;
  if (additionalContext.length > 9e3) return { decision: "block", reason: `This is Watch's answer, not an error.
${outcome}` };
  return { hookSpecificOutput: { hookEventName: "UserPromptExpansion", additionalContext } };
}
function server(send, terminal = inTerminalVersion(), run3 = runForPerson) {
  const waiting2 = /* @__PURE__ */ new Map();
  let forms = false, open3 = false, next = 0;
  const ask3 = async (message, properties) => {
    if (!forms) return null;
    if (!showsWhole(message, terminal)) throw new CutOff();
    const id = `form-${++next}`;
    const r = await new Promise((done) => {
      waiting2.set(id, done);
      send({ id, method: "elicitation/create", params: { mode: "form", message, requestedSchema: { type: "object", properties, required: Object.keys(properties).filter((k) => properties[k].default === void 0) } } });
    });
    return r?.action === "accept" ? Object.fromEntries(Object.entries(isObject(r.content) ? r.content : {}).map(([k, v]) => [k, String(v)])) : null;
  };
  return async (m) => {
    const { id, method } = m, params = isObject(m.params) ? m.params : {};
    if (!method) {
      const done = waiting2.get(String(id));
      waiting2.delete(String(id));
      done?.(isObject(m.result) ? m.result : null);
      return;
    }
    if (id === void 0) return;
    if (method === "initialize") {
      forms = isObject(params.capabilities) && isObject(params.capabilities.elicitation);
      const asked = String(params.protocolVersion);
      send({ id, result: { protocolVersion: ["2025-06-18", "2025-11-25"].includes(asked) ? asked : "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "maxwatch", version: "1" } } });
    } else if (method === "ping") send({ id, result: {} });
    else if (method === "tools/list") send({ id, result: { tools: [TOOL] } });
    else if (method === "tools/call" && params.name === TOOL.name) {
      const a = isObject(params.arguments) ? params.arguments : {};
      let reason = "A form is open already. Answer or decline that one first.";
      if (!open3) {
        open3 = true;
        try {
          reason = await run3(String(a.action), String(a.args ?? ""), ask3);
        } catch (e) {
          reason = e.message;
        } finally {
          open3 = false;
        }
      }
      send({ id, result: { content: [{ type: "text", text: JSON.stringify(answerForHook(reason)) }] } });
    } else send({ id, error: { code: -32601, message: "Not supported" } });
  };
}
async function serve() {
  console.log = console.error;
  const take = server((m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n"));
  for await (const l of createInterface2({ input: process.stdin })) {
    let m;
    try {
      m = JSON.parse(l);
    } catch {
      continue;
    }
    if (isObject(m)) void take(m);
  }
  process.exit(0);
}
var blockAgents = () => JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "Only the user can open this form, by typing /maxwatch:approve or /maxwatch:stop." } });

// src/session.ts
import { readFileSync as readFileSync11 } from "node:fs";
import { resolve as resolve4 } from "node:path";

// src/daily.ts
import { mkdirSync as mkdirSync8, rmSync as rmSync7, statSync as statSync7, writeFileSync as writeFileSync8 } from "node:fs";
import { basename as basename11, join as join19 } from "node:path";
var key2 = (f) => f.outcome === "update" ? `${f.id}\0${f.new_powers?.length ?? 0}${f.new_behaviour?.some((d) => d.strong) ? "\0serious" : ""}` : `${f.id}\0${fingerprint(f)}`;
var keysOf = (f) => f.marks?.map((m) => `${f.id}\0${m}`) ?? [key2(f)];
var isNews = (f) => ["security", "deadline", "affects", "broken", "update"].includes(f.outcome) || f.id.startsWith("changed:tools:") || f.id.startsWith("scripts-start:");
function news() {
  const d = loadDaily(), last = loadScan();
  if (!d || last && last.at >= d.at) return [];
  const known2 = /* @__PURE__ */ new Set([...(last?.findings ?? []).flatMap(keysOf), ...d.told]);
  return d.findings.filter((f) => isNews(f) && keysOf(f).some((k) => !known2.has(k)));
}
function markTold(fs) {
  const d = loadDaily();
  if (d && fs.length) saveDaily({ ...d, told: [.../* @__PURE__ */ new Set([...d.told, ...fs.flatMap(keysOf)])] });
}
var sameDay = (a, b) => new Date(a).toDateString() === b.toDateString();
function isDue(now = /* @__PURE__ */ new Date()) {
  if (!loadConfig().daily || !loadBaseline()) return false;
  const at2 = loadHistory()?.checked?.at;
  return !at2 || !sameDay(at2, now);
}
var HOUR2 = 36e5;
var SOON = 5 * 6e4;
async function changed() {
  const cfg = loadConfig(), h = loadHistory();
  if (!cfg.daily || !h) return void 0;
  const open3 = withOpen(h);
  return movedOn(cfg.repos.filter((r) => open3.has(basename11(r))), h.commits ?? {});
}
function claim(now = Date.now(), every = HOUR2) {
  const lock2 = join19(stateDir(), "daily.lock");
  try {
    if (now - statSync7(lock2).mtimeMs < every) return false;
    rmSync7(lock2, { force: true });
  } catch {
  }
  try {
    mkdirSync8(stateDir(), { recursive: true, mode: 448 });
    writeFileSync8(lock2, "", { flag: "wx", mode: 384 });
    return true;
  } catch {
    return false;
  }
}
var online = async () => {
  try {
    await fetch("https://api.osv.dev/", { method: "HEAD", signal: AbortSignal.timeout(1e4) });
    return true;
  } catch {
    return false;
  }
};
async function daily(cwd, look = { online, changed, scan: () => scan(loadConfig(), false) }) {
  const due = isDue(), why = due ? void 0 : await look.changed();
  if (!due && !why) return null;
  if (!claim(Date.now(), why === "new" ? SOON : HOUR2) || !await look.online()) return null;
  const s = await look.scan(), before = loadDaily(), last = loadScan();
  if (s.findings.some((f) => f.id.startsWith("unknown:osv"))) {
    const old = (before && (!last || before.at > last.at) ? before : last)?.findings.filter((f) => f.outcome === "security" && f.check === "package") ?? [];
    s.findings.push(...old.filter((f) => !s.findings.some((x) => x.id === f.id)));
  }
  const cloudless = s.findings.filter((f) => f.id.startsWith("unknown:cloud:")).map((f) => f.id.slice("unknown:".length));
  if (cloudless.length) {
    const old = (before && (!last || before.at > last.at) ? before : last)?.findings.filter((f) => f.outcome === "security" && cloudless.some((c) => f.id.startsWith(`${c}:`))) ?? [];
    s.findings.push(...old.filter((f) => !s.findings.some((x) => x.id === f.id)));
  }
  const silent = s.findings.flatMap((f) => {
    const [, kind2, host2] = f.id.match(/^unknown:(site|scripts|keys|files):(.+)$/) ?? [];
    return !kind2 ? [] : kind2 === "site" ? [`scripts:${host2}`, `keys:${host2}`, `files:${host2}`] : [`${kind2}:${host2}`];
  });
  if (silent.length) {
    const old = (before && (!last || before.at > last.at) ? before : last)?.findings.filter((f) => f.outcome === "security" && silent.includes(f.id)) ?? [];
    s.findings.push(...old.filter((f) => !s.findings.some((x) => x.id === f.id)));
  }
  const keys = new Set(s.findings.flatMap(keysOf));
  saveDaily({ at: s.at, findings: s.findings, told: (before?.told ?? []).filter((k) => keys.has(k)) });
  if (loadConfig().exclude.some((x) => appliesTo(x, cwd))) return null;
  const fresh = news(), urgent = fresh.filter((f) => f.outcome === "security").length, failed = s.findings.filter((f) => f.outcome === "unknown").length;
  if (!fresh.length) return null;
  return `MaxWatch's daily check found ${fresh.length} new thing${fresh.length > 1 ? "s" : ""}${urgent ? `, ${urgent} of them about security` : ""}${failed ? `, and could not check ${failed}` : ""}. The user has not seen this yet. /maxwatch:check shows the full report.`;
}

// src/session.ts
var NOT_YET = "MaxWatch hasn't checked your setup yet. Run /maxwatch:check.";
function sessionMessage(cwd) {
  const cfg = loadConfig();
  if (cfg.exclude.some((x) => appliesTo(x, cwd))) return null;
  let base = loadBaseline();
  if (!base) return NOT_YET;
  const now = snapshot(inventory(cfg.repos)).items, more = adopt(base, now);
  if (more) {
    saveBaseline(more);
    base = more;
  }
  const changed2 = changedSince(base, now), risky = changed2.filter((f) => f.new_powers?.length || f.new_behaviour?.some((d) => d.strong));
  const fresh = news(), urgentNew = fresh.filter((f) => f.outcome === "security").length;
  const found = fresh.length ? `the daily check found ${fresh.length} new thing${fresh.length > 1 ? "s" : ""}${urgentNew ? `, ${urgentNew} about security` : ""}: ${fresh.slice(0, 3).map((f) => quote(f.item, 80)).join(", ")}` : "";
  markTold(fresh);
  if (changed2.length) return `MaxWatch: ${changed2.length} thing${changed2.length > 1 ? "s" : ""} changed since you last accepted your setup${risky.length ? `, ${risky.length} with new powers` : ""}: ${(risky.length ? risky : changed2).slice(0, 3).map((f) => quote(f.item, 80)).join(", ")}.${found ? ` Also, ${found}.` : ""} Run /maxwatch:check.`;
  if (found) return `MaxWatch: ${found}. Run /maxwatch:check.`;
  const report = loadScan(), later = loadDaily(), scan2 = later && (!report || later.at > report.at) ? later : report, last = scan2?.at, urgent = scan2?.findings.filter((f) => f.outcome === "security").length ?? 0;
  const remote = scan2?.findings.filter((f) => f.id.startsWith("changed:tools:")).length ?? 0;
  if (remote) return `MaxWatch: ${remote} remote MCP server${remote > 1 ? "s" : ""} changed ${remote > 1 ? "their" : "its"} tools, seen in the check on ${last.slice(0, 10)}. Run /maxwatch:check.`;
  if (urgent) return `MaxWatch: ${urgent} security finding${urgent > 1 ? "s" : ""} from the check on ${last.slice(0, 10)} still open. Run /maxwatch:check.`;
  return !last || daysSince(last) > 7 ? "MaxWatch: the last full check was over a week ago. Run /maxwatch:check." : null;
}
function hook() {
  if (process.env.CLAUDE_CODE_REMOTE === "true") return null;
  let input;
  try {
    input = JSON.parse(readFileSync11(0, "utf8"));
  } catch {
    input = {};
  }
  if (isObject(input) && input.source === "compact") return null;
  return { cwd: resolve4(isObject(input) && typeof input.cwd === "string" ? input.cwd : process.cwd()), ...isObject(input) && typeof input.source === "string" ? { source: input.source } : {} };
}
function sessionStart() {
  const at2 = hook();
  if (!at2) return;
  const { cwd } = at2;
  let message;
  try {
    message = sessionMessage(cwd);
  } catch (e) {
    message = `MaxWatch could not check for changes: ${quote(e.message, 120)}`;
  }
  if (message === NOT_YET) {
    if ((at2.source ?? "startup") !== "startup" || process.env.CLAUDE_CODE_ENTRYPOINT === "sdk-cli") return;
    let say2 = null;
    try {
      say2 = offer();
    } catch {
    }
    if (say2) process.stdout.write(JSON.stringify({ systemMessage: message, hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: say2 } }) + "\n");
    return;
  }
  if (message) process.stdout.write(JSON.stringify({ systemMessage: message }) + "\n");
}
async function sessionDaily() {
  const at2 = hook();
  if (!at2) return;
  const { cwd } = at2;
  const before = loadDaily()?.at, found = await daily(cwd);
  let made = 0;
  try {
    made = await autoFix();
  } catch {
  }
  if (made || loadDaily()?.at !== before || logWaits()) try {
    sendLog(run);
  } catch {
  }
  const line2 = [found, made && !loadConfig().exclude.some((x) => appliesTo(x, cwd)) ? `MaxWatch opened ${made} pull request${made > 1 ? "s" : ""} with package fixes. The user merges, nobody else. /maxwatch:check shows the link${made > 1 ? "s" : ""}.` : ""].filter(Boolean).join(" ");
  if (line2) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: line2 } }) + "\n");
}

// src/cli.ts
var HELP = `MaxWatch: what changed under your Claude setup and projects.

  check                    look everything up and list what needs you
  list                     show the last check again
  report [--open]          write the last check as a page on this computer, with scores
  add <folder>...          watch a project
  repos                    list watched projects
  suggest                  list projects you recently used Claude Code in, to add
  private <name>...        never send these package names anywhere (@scope/* works)
  daily on                 run a full check by itself, in the first session of each day
  exclude <folder>...      stay quiet at session start in this folder
  vendors                  list the changelogs it can read
  vendor add <name> <address> [--package <name>] [--host <host>]
                           read another vendor's changelog (RSS, Atom or Markdown)
  site add <address>       check a website of yours: missing browser protections, code
                           from new places, and files that should not be public
  sites                    list watched websites
  cloud add supabase <project>, cloud add vercel <team>
                           read the security settings of a cloud account, with the
                           command-line tool you are signed in to. Changes nothing
  clouds                   list watched cloud accounts
  tool add <command> <npm:package | pypi:package | github:owner/repo>
                           check another command-line tool
  fix plan <number>        say what fixing a finding takes
  fix start <number> [--in <folder>] [--run "<check>"]
                           prepare the fix on its own branch, in a separate copy
  fix test [<name>]        run the project's checks again and compare
  fix pr [<name>] [--title "..."] [--note "..."]
                           open a pull request. Never merges
  fix auto                 where Watch may open pull requests by itself
  fix auto on <folder>, fix auto off <folder>
                           small package fixes only, after a check. Off to begin with
  fix auto run             do that now, for the last check
  log                      where the numbers of findings and fixes go
  log on <owner/name>, log off
                           keep them as a page in a private GitHub repository of yours,
                           brought up to date after each check. Off to begin with
  log now                  bring it up to date now
  log show                 what is open and fixed in each project. Only shown here
  totals [--into <file>]   what was found and fixed, as numbers only
  results                  how the pull requests did, for each kind of fix
  fix list, fix drop [<name>]
                           list the copies, or remove one

Only you, in your own terminal, or in a form with /maxwatch:approve and /maxwatch:stop:
  approve <number>...      install a reviewed plugin update, or accept a change
  ignore <number>...       hide a finding until something about it changes
  snooze <number> [days]   hide it for a while (14 days)
  daily off                stop the daily check
  remove <folder>...       stop watching a project
  site remove <address>    stop checking a website
  cloud remove <id>        stop checking a cloud account
  vendor remove <name>     stop reading a changelog you added
  tool remove <command>    stop checking a tool you added

Its own files are in ${tilde(stateDir())}.
`;
async function main([cmd, ...args]) {
  const cfg = loadConfig(), json = args.includes("--json"), folder = (p) => {
    const full = resolve5(p.replace(/^~(?=\/|$)/, homedir10()));
    return existsSync16(full) ? realpathSync5(full) : full;
  };
  switch (cmd) {
    case "check": {
      const s = await scan(), sent = sendLog(run);
      process.stdout.write(json ? JSON.stringify(s, null, 2) + "\n" : digest(s) + (sent ? `
${sent}
` : ""));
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
    case "report": {
      const s = loadScan();
      if (!s) {
        console.error("Nothing has been checked yet. Run a check first.");
        return 1;
      }
      const to = savePage(s);
      console.log(to);
      if (args.includes("--open")) {
        const [tool, ...first] = process.platform === "darwin" ? ["open"] : process.platform === "win32" ? ["cmd", "/c", "start", ""] : ["xdg-open"], r = spawnSync4(tool, [...first, to], { stdio: "ignore", timeout: 1e4 });
        if (r.status !== 0) {
          console.error("Could not open it. Open that file in your browser.");
          return 1;
        }
      }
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
        if (!existsSync16(f) || !statSync8(f).isDirectory()) {
          console.error(`Not a folder: ${a}`);
          return 2;
        }
        const list5 = cmd === "add" ? cfg.repos : cfg.exclude;
        if (!list5.includes(f)) list5.push(f);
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
        cfg.auto = cfg.auto?.filter((x) => x !== f);
        console.log(`Stopped watching ${tilde(f)}`);
      }
      saveConfig(cfg);
      return 0;
    }
    case "repos":
      console.log(cfg.repos.length ? cfg.repos.map(tilde).join("\n") : "No projects are being watched. Add one with: add <folder>");
      return 0;
    case "suggest":
      console.log(suggestText(suggest(process.cwd())));
      return 0;
    case "private":
      cfg.private = [.../* @__PURE__ */ new Set([...cfg.private, ...args])];
      saveConfig(cfg);
      console.log(`Private: ${cfg.private.join(", ") || "none"}`);
      return 0;
    case "vendors":
      for (const v of vendorList(cfg.vendors)) console.log(`${v.name}: ${v.feed}`);
      return 0;
    case "vendor": {
      const [what, name, feed, ...rest] = args;
      if (what === "add" && name && feed) {
        if (!/^https:\/\/[^\s]+$/.test(feed)) {
          console.error("The address has to start with https://");
          return 2;
        }
        const packages = [], hosts = [];
        for (let i = 0; i < rest.length; i += 2) {
          if (!["--package", "--host"].includes(rest[i]) || !rest[i + 1]) {
            console.error("Use --package <name> or --host <host>, each with a value.");
            return 2;
          }
          (rest[i] === "--package" ? packages : hosts).push(rest[i + 1]);
        }
        const r = await getText(feed), entries = r.ok ? readChangelog(r.value, feed) : null;
        if (!entries?.length) {
          console.error(`Not added: ${r.ok ? "Watch can't find dated entries there. It reads RSS, Atom and Markdown, not web pages" : r.error}.`);
          return 1;
        }
        cfg.vendors = [...cfg.vendors.filter((v) => v.name.toLowerCase() !== name.toLowerCase()), { name, feed, packages, hosts }];
        saveConfig(cfg);
        console.log(`Reading ${name}: ${entries.length} entries found. ${packages.length || hosts.length ? "Used for projects that mention those packages or hosts." : "Used for every project."}`);
        return 0;
      }
      if (what === "remove" && name) {
        const no = refusal();
        if (no) {
          console.error(no);
          return 2;
        }
        if (!cfg.vendors.some((v) => v.name.toLowerCase() === name.toLowerCase())) {
          console.error(`You haven't added ${name}.`);
          return 2;
        }
        cfg.vendors = cfg.vendors.filter((v) => v.name.toLowerCase() !== name.toLowerCase());
        saveConfig(cfg);
        console.log(`Stopped reading ${name}`);
        return 0;
      }
      console.error("Use: vendor add <name> <address> [--package <name>] [--host <host>], or vendor remove <name>");
      return 2;
    }
    case "sites":
      console.log(cfg.sites.length ? cfg.sites.join("\n") : "No websites are being watched. Add one with: site add <address>");
      return 0;
    case "site": {
      const [what, address2] = args, site = address2 ? siteAddress(address2) : null;
      if (!["add", "remove"].includes(what) || !address2) {
        console.error("Use: site add <address>, or site remove <address>");
        return 2;
      }
      if (!site) {
        console.error(`Not a public https address: ${address2}`);
        return 2;
      }
      if (what === "remove") {
        const no = refusal();
        if (no) {
          console.error(no);
          return 2;
        }
        if (!cfg.sites.includes(site)) {
          console.error(`Not being watched: ${site}`);
          return 2;
        }
        cfg.sites = cfg.sites.filter((x) => x !== site);
      } else if (!cfg.sites.includes(site)) cfg.sites.push(site);
      saveConfig(cfg);
      console.log(`${what === "add" ? "Watching" : "Stopped watching"} ${site}`);
      return 0;
    }
    case "clouds":
      console.log(cfg.clouds.length ? cfg.clouds.map((c) => `${cloudName(c)}: ${c.id}`).join("\n") : "No cloud accounts are being watched. Add one with: cloud add supabase <project>, or cloud add vercel <team>");
      return 0;
    case "cloud": {
      const [what, a, b] = args, kind2 = CLOUDS.find((k) => k === a);
      if (what === "remove" && a) {
        const no = refusal();
        if (no) {
          console.error(no);
          return 2;
        }
        if (!cfg.clouds.some((c2) => c2.id === a)) {
          console.error(`Not being watched: ${a}`);
          return 2;
        }
        cfg.clouds = cfg.clouds.filter((c2) => c2.id !== a);
        saveConfig(cfg);
        console.log(`Stopped watching ${a}`);
        return 0;
      }
      if (what !== "add" || !kind2 || !b) {
        console.error("Use: cloud add supabase <project>, cloud add vercel <team>, or cloud remove <id>");
        return 2;
      }
      const c = await findCloud(kind2, b);
      if (typeof c === "string") {
        console.error(c);
        return 1;
      }
      cfg.clouds = [...cfg.clouds.filter((x) => x.kind !== c.kind || x.id !== c.id), c];
      saveConfig(cfg);
      console.log(`Watching ${cloudName(c)}. Watch only reads its settings.`);
      return 0;
    }
    case "tool": {
      const [what, name, source] = args;
      if (what === "add" && name && source) {
        if (!/^[\w][\w.-]*$/.test(name) || !TOOL_SOURCE.test(source)) {
          console.error("Use: tool add <command> <npm:package | pypi:package | github:owner/repo>");
          return 2;
        }
        cfg.tools[name] = source;
        saveConfig(cfg);
        console.log(`Checking ${name} against ${source}`);
        return 0;
      }
      if (what === "remove" && name) {
        const no = refusal();
        if (no) {
          console.error(no);
          return 2;
        }
        if (!(name in cfg.tools)) {
          console.error(name in CLIS ? `${name} is built in. Hide its findings with ignore.` : `You haven't added ${name}.`);
          return 2;
        }
        delete cfg.tools[name];
        saveConfig(cfg);
        console.log(`Stopped checking ${name}`);
        return 0;
      }
      console.error("Use: tool add <command> <source>, or tool remove <command>");
      return 2;
    }
    case "fix":
      if (args[0] === "auto") {
        const no = args[1] === "on" ? refusal() : null;
        if (no) {
          console.error(no.replace("approve in", "approve auto in"));
          return 2;
        }
        return auto(args.slice(1), folder, (list5) => saveConfig({ ...cfg, auto: list5 }));
      } else {
        const i = args.indexOf("--in");
        if (i >= 0 && args[i + 1]) args[i + 1] = folder(args[i + 1]);
        return fix(args);
      }
    case "log": {
      const [what, repo] = args;
      if (what === "on") {
        const no = refusal();
        if (no) {
          console.error(no.replace("approve in", `approve log ${repo ?? "<owner/name>"} in`));
          return 2;
        }
        try {
          const why = unsafe(run, repo ?? "");
          if (why) {
            console.error(why);
            return 1;
          }
        } catch (e) {
          if (!(e instanceof Stop)) throw e;
          console.error(e.message);
          return 1;
        }
        saveConfig({ ...cfg, log: { repo, name: cfg.log?.name ?? logName() } });
        console.log(loadHistory() ? sendLog(run) : `The private log is on: ${repo}. It starts with the next check.`);
        return 0;
      }
      if (what === "off") {
        saveConfig({ ...cfg, log: void 0 });
        console.log("The private log is off. What is on GitHub stays there.");
        return 0;
      }
      if (what === "now") {
        const say2 = sendLog(run);
        console.log(say2 ?? "The private log is off, or nothing has been checked yet.");
        return say2 ? loadHistory()?.sent?.ok ? 0 : 1 : 1;
      }
      if (what === "show") {
        const h = loadHistory();
        if (!h) {
          console.error("Nothing has been checked yet. Run a check first.");
          return 1;
        }
        process.stdout.write(details(h));
        return 0;
      }
      if (what) {
        console.error("Use: log on <owner/name>, log off, log now or log show");
        return 2;
      }
      const sent = loadHistory()?.sent;
      console.log(cfg.log ? `The private log goes to https://github.com/${cfg.log.repo}. It holds overall numbers only.${sent ? `
${sent.at.slice(0, 10)}: ${sent.say}` : ""}` : "The private log is off. To turn it on: /maxwatch:approve log <owner/name>");
      return 0;
    }
    case "results": {
      const h = loadHistory();
      if (!h) {
        console.error("Nothing has been checked yet. Run a check first.");
        return 1;
      }
      process.stdout.write(results(saveSettled(h, run)()));
      return 0;
    }
    case "totals": {
      let h = loadHistory();
      if (!h) {
        console.error("Nothing has been checked yet. Run a check first.");
        return 1;
      }
      h = saveSettled(h, run)();
      const at2 = args.indexOf("--into");
      if (at2 < 0) {
        process.stdout.write(totals(h));
        return 0;
      }
      if (!args[at2 + 1]) {
        console.error("Which file? totals --into <file>");
        return 2;
      }
      try {
        console.log(putTotals(folder(args[at2 + 1]), totals(h)));
        return 0;
      } catch (e) {
        if (!(e instanceof Stop)) throw e;
        console.error(e.message);
        return 1;
      }
    }
    case "approve":
      return approve(args);
    case "ignore":
    case "snooze":
      return hide(cmd, args);
    case "daily": {
      if (args[0] === "off") {
        const no = refusal();
        if (no) {
          console.error(no);
          return 2;
        }
      } else if (args[0] !== "on") {
        console.log(`The daily check is ${cfg.daily ? "on" : "off"}. Use: daily on, or daily off`);
        return args.length ? 2 : 0;
      }
      saveConfig({ ...cfg, daily: args[0] === "on" });
      console.log(args[0] === "off" ? "The daily check is off." : `The daily check is on. It runs in the background of the first Claude Code session of each day.${loadBaseline() ? "" : " Run a check yourself first: that records your starting point."}`);
      return 0;
    }
    case "session-start":
      sessionStart();
      return 0;
    case "session-daily":
      await sessionDaily();
      return 0;
    case "serve":
      await serve();
      return 0;
    case "block-agents":
      process.stdout.write(blockAgents() + "\n");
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
