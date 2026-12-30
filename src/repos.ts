// Reads your projects: packages, locked versions and model names. No network.
import { execFileSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { basename, extname, join, relative, sep } from "node:path";
import type { Locked } from "./net.js";
import type { Match } from "./types.js";
import { isObject } from "./util.js";

export const SKIP = new Set(["node_modules", ".git", "dist", "build", "out", ".next", ".vercel", ".turbo", "coverage", "vendor", ".venv", "venv", "__pycache__", "target", ".maxme", ".axme-code"]);
export const LOCKS = new Set(["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "uv.lock", "poetry.lock"]);

const AGENT_SKILLS = /(^|\/)\.(?:claude|cursor|codex|agents|gemini|windsurf)\/(?:skills|plugins)\//;
/** Practice material: examples that come with an agent skill, and test fixtures. Your project doesn't run it. A skill's own scripts and packages do run, so those still count. */
export const isSample = (file: string) => /(^|\/)(?:__fixtures__|fixtures?|testdata)\//i.test(file) || (AGENT_SKILLS.test(file) && /(?:^|[/_.-])(?:samples?|examples?|fixtures?|demo|mocks?|tests?|test-project|templates?)(?=[/_.-]|$)/i.test(file.replace(AGENT_SKILLS, "/")));

/** Whether a file is the project's own, not something built or installed. */
export const shareable = (f: string) => /^\.github\//.test(f) || !f.split("/").slice(0, -1).some((d) => SKIP.has(d));

/** Files git knows or would add; without git, a plain walk. Relative paths. */
export function projectFiles(root: string): { files: string[]; git: boolean } {
  let files: string[] | undefined;
  try { files = execFileSync("git", ["-c", "core.fsmonitor=false", "-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "ignore"] }).split("\0").filter(Boolean); } catch { /* not a git repo */ }
  const git = Boolean(files);
  if (!files) {
    files = [];
    const walk = (dir: string) => { for (const e of readdirSync(dir, { withFileTypes: true })) { if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(join(dir, e.name)); } else if (e.isFile()) files!.push(relative(root, join(dir, e.name)).split(sep).join("/")); } };
    walk(root);
  }
  return { git, files: files.filter(shareable) };
}

/** A folder in the project that is read from somewhere else, such as Watch's copy of GitHub's main branch. "" is the whole project. Without a `dir` it isn't read, because the same project is read already, unless `here` says to read it from this computer after all. */
export interface Part { at: string; dir?: string; here?: true; branch: string }
type Placed = Pick<Repo, "path" | "parts">;
const partOf = (parts: Part[], file: string) => parts.filter((p) => !p.at || file.startsWith(`${p.at}/`)).sort((a, b) => b.at.length - a.at.length)[0];
/** Where a file of the project is on this disk. */
export function placeOf(repo: Placed, file: string): string {
  const p = partOf(repo.parts ?? [], file);
  return p?.dir ? join(p.dir, p.at ? file.slice(p.at.length + 1) : file) : join(repo.path, file);
}

/** The files of a project, from every place that it is read from. */
function filesOf(path: string, parts: Part[]): { files: string[]; git: boolean } {
  const whole = parts.find((p) => !p.at && p.dir);
  if (whole) return projectFiles(whole.dir!);
  const here = projectFiles(path);
  return { git: here.git, files: [...here.files.filter((f) => { const p = partOf(parts, f); return !p || p.here; }), ...parts.flatMap((p) => (p.dir ? projectFiles(p.dir).files.map((f) => `${p.at}/${f}`).filter((f) => partOf(parts, f) === p) : []))] };
}

function text(repo: Placed, file: string, max: number): string | undefined {
  try { const at = placeOf(repo, file), st = lstatSync(at); return st.isFile() && st.size <= max ? readFileSync(at, "utf8") : undefined; } catch { return undefined; }
}

export interface Dep extends Locked { file: string; dev: boolean; exact: boolean }
export interface Repo { path: string; name: string; /** What is read from somewhere else than `path`. */ parts?: Part[]; /** Whether git says which files are shared. */ git: boolean; files: string[]; direct: Dep[]; locked: Locked[]; names: Set<string>; problems: string[] }

export function parseLock(file: string, body: string): { all: Locked[]; direct: Map<string, string> } {
  const all: Locked[] = [], direct = new Map<string, string>(), name = basename(file);
  const npm = (n: string, v: string, devOnly = false) => all.push({ ecosystem: "npm", name: n, version: v, ...(devOnly ? { devOnly } : {}) });
  if (name === "package-lock.json" || name === "npm-shrinkwrap.json") {
    const j = JSON.parse(body) as Record<string, unknown>;
    if (isObject(j.packages)) for (const [path, p] of Object.entries(j.packages)) {
      const i = path.lastIndexOf("node_modules/");
      if (i < 0 || !isObject(p) || typeof p.version !== "string" || p.link) continue;
      const n = typeof p.name === "string" ? p.name : path.slice(i + 13);
      npm(n, p.version, p.dev === true);
      if (i === 0) direct.set(path.slice(13), p.version);
    }
    else if (isObject(j.dependencies)) { const walk = (d: Record<string, unknown>, top: boolean) => { for (const [n, p] of Object.entries(d)) if (isObject(p) && typeof p.version === "string") { npm(n, p.version); if (top) direct.set(n, p.version); if (isObject(p.dependencies)) walk(p.dependencies, false); } }; walk(j.dependencies, true); }
  } else if (name === "pnpm-lock.yaml") {
    let section = "", current = "";
    for (const line of body.split(/\r?\n/)) {
      const top = line.match(/^(\w+):/);
      if (top) { section = top[1]; continue; }
      if (section === "packages") { const m = line.match(/^ {2}['"]?\/?((?:@[^@/'"\s]+\/)?[^@/'"\s]+)[@/](\d[^('":\s]*)/); if (m) npm(m[1], m[2]); }
      if (section === "importers" || section === "dependencies" || section === "devDependencies") {
        const dep = line.match(/^ +['"]?((?:@[\w.~-]+\/)?[\w.~-]+)['"]?:\s*(\d[^\s(]*)?/);
        const v = line.match(/^ +version:\s*['"]?(\d[^\s('"]*)/);
        if (v) { if (!direct.has(current)) direct.set(current, v[1]); } else if (dep && !["specifier", "version"].includes(dep[1])) { current = dep[1]; if (dep[2] && !direct.has(current)) direct.set(current, dep[2]); }
      }
    }
  } else if (name === "yarn.lock") {
    let names: string[] = [];
    for (const line of body.split(/\r?\n/)) {
      if (/^\S.*:$/.test(line) && !line.startsWith("#")) names = [...line.slice(0, -1).replaceAll('"', "").matchAll(/(?:^|,\s*)((?:@[^@/,\s]+\/)?[^@/,\s]+)@/g)].map((m) => m[1]);
      const v = line.match(/^ {2}version:? "?(\d[^"\s]*)"?/);
      if (v && names.length) { npm(names[0], v[1]); if (!direct.has(names[0])) direct.set(names[0], v[1]); names = []; }
    }
  } else if (name === "bun.lock") {
    for (const m of body.matchAll(/^\s*"([^"]+)":\s*\["((?:@[^@/"]+\/)?[^@/"]+)@(\d[^"]*)"/gm)) { npm(m[2], m[3]); if (m[1] === m[2]) direct.set(m[2], m[3]); }
  } else if (name === "uv.lock" || name === "poetry.lock") {
    for (const block of body.split("[[package]]").slice(1)) {
      const n = block.match(/^name = "([^"]+)"/m)?.[1], v = block.match(/^version = "([^"]+)"/m)?.[1];
      if (n && v && !/^source = \{ (?:virtual|editable|directory)/m.test(block)) { all.push({ ecosystem: "PyPI", name: n, version: v }); direct.set(n.toLowerCase().replace(/[_.]+/g, "-"), v); }
    }
  }
  // The same version can be there twice. It is only for development when every copy is.
  const seen = new Map<string, Locked>();
  for (const p of all) { const k = `${p.name}@${p.version}`, had = seen.get(k); if (!had) seen.set(k, p); else if (!p.devOnly) delete had.devOnly; }
  return { all: [...seen.values()], direct };
}

export function readRepo(path: string, parts: Part[] = []): Repo {
  const { files, git } = filesOf(path, parts), repo: Repo = { path, name: basename(path), ...(parts.length ? { parts } : {}), git, files, direct: [], locked: [], names: new Set(), problems: [] };
  const locks = new Map<string, ReturnType<typeof parseLock>>();
  const mark = <T extends Locked>(p: T, file: string): T => (isSample(file) ? { ...p, sample: true } : p);
  for (const f of files.filter((x) => LOCKS.has(basename(x)))) {
    const body = text(repo, f, 40 << 20);
    try { if (body === undefined) throw new Error(); const l = parseLock(f, body); locks.set(f, l); repo.locked.push(...l.all.map((p) => mark(p, f))); } catch { repo.problems.push(`${f} could not be read`); }
  }
  // The lock file next to the manifest, or in the nearest folder above it.
  const lockedVersion = (manifest: string, name: string, py: boolean) => {
    const dirs = manifest.split("/").slice(0, -1);
    for (let i = dirs.length; i >= 0; i--) {
      const at = dirs.slice(0, i).join("/");
      for (const [f, l] of locks) if (/(uv|poetry)\.lock$/.test(f) === py && f.split("/").slice(0, -1).join("/") === at) { const v = l.direct.get(py ? name.toLowerCase().replace(/[_.]+/g, "-") : name); if (v) return v; }
    }
    return undefined;
  };
  for (const f of files.filter((x) => basename(x) === "package.json")) {
    let j: unknown;
    try { j = JSON.parse(text(repo, f, 2 << 20) ?? ""); } catch { repo.problems.push(`${f} could not be read`); continue; }
    if (!isObject(j)) continue;
    for (const kind of ["dependencies", "devDependencies", "optionalDependencies"]) for (const [name, range] of Object.entries(isObject(j[kind]) ? j[kind] : {})) {
      if (!isSample(f)) repo.names.add(name);
      if (typeof range !== "string" || /^(workspace|file|link|git|github|https?|portal|patch|catalog)[:+]|^[\w-]+\/[\w.-]+(#|$)/.test(range)) continue;
      const real = range.match(/^npm:((?:@[^@/]+\/)?[^@]+)@(.+)$/), v = lockedVersion(f, name, false), min = (real?.[2] ?? range).match(/^[~^=v\s]*(\d+\.\d+\.\d+[\w.+-]*)$/)?.[1];
      if (v ?? min) repo.direct.push(mark({ ecosystem: "npm", name: real?.[1] ?? name, version: (v ?? min)!, file: f, dev: kind === "devDependencies", exact: Boolean(v) }, f));
      if (!v && min) repo.locked.push(mark({ ecosystem: "npm", name: real?.[1] ?? name, version: min }, f));
    }
  }
  for (const f of files.filter((x) => /(^|\/)requirements[\w.-]*\.txt$/.test(x))) for (const line of (text(repo, f, 2 << 20) ?? "").split(/\r?\n/)) {
    const m = line.match(/^\s*([\w.-]+)(?:\[[^\]]*\])?\s*==\s*([\w.+!-]+)/), any = line.match(/^\s*([A-Za-z][\w.-]*)/);
    if (any && !isSample(f)) repo.names.add(any[1]);
    if (m) { const d = mark({ ecosystem: "PyPI" as const, name: m[1], version: m[2] }, f); repo.direct.push({ ...d, file: f, dev: /dev|test/.test(basename(f)), exact: true }); repo.locked.push(d); }
  }
  for (const f of files.filter((x) => basename(x) === "pyproject.toml")) {
    const body = text(repo, f, 2 << 20) ?? "", names = new Set<string>();
    for (const block of body.matchAll(/^(?:dependencies|[\w-]+)\s*=\s*\[([\s\S]*?)^\s*\]|^dependencies\s*=\s*\[(.*)\]/gm)) for (const m of (block[1] ?? block[2] ?? "").matchAll(/["']([A-Za-z][\w.-]*)\s*(?:\[[^\]]*\])?\s*(?:[<>=~!;@ ][^"']*)?["']/g)) names.add(m[1]);
    for (const s of body.matchAll(/^\[tool\.poetry\.(?:group\.\w+\.)?(?:dev-)?dependencies\]\n([\s\S]*?)(?=^\[|(?![\s\S]))/gm)) for (const m of s[1].matchAll(/^([A-Za-z][\w.-]*)\s*=/gm)) if (m[1] !== "python") names.add(m[1]);
    for (const name of names) { const v = lockedVersion(f, name, true); if (v) { if (!isSample(f)) repo.names.add(name); repo.direct.push(mark({ ecosystem: "PyPI", name, version: v, file: f, dev: false, exact: true }, f)); } }
  }
  // Real use comes first, so a package that is also in a sample still counts.
  const once = <T extends Locked>(xs: T[]) => { const seen = new Map<string, T>(); for (const p of [...xs.filter((x) => !x.sample), ...xs.filter((x) => x.sample)]) { const k = `${p.ecosystem}:${p.name}@${p.version}`, had = seen.get(k); if (!had) seen.set(k, p); else if (!p.sample && !p.devOnly) delete had.devOnly; } return [...seen.values()]; };
  repo.locked = once(repo.locked);
  repo.direct = once(repo.direct);
  return repo;
}

const CODE = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".py", ".go", ".rb", ".rs", ".java", ".kt", ".swift", ".php", ".cs", ".vue", ".svelte", ".astro", ".sh", ".sql"]);
const CONFIG = new Set([".json", ".jsonc", ".yaml", ".yml", ".toml", ".env", ".ini", ".properties"]);

type Kind = Match["kind"];
export type Line = { file: string; line: number; kind: Kind };
export const sourceText = (repo: Repo, file: string) => text(repo, file, 1 << 20);
/** Every line of code and config worth reading. Lock files are left out, and so are whole-line comments and documents unless asked for. */
export function scanLines(repo: Repo, want: { comments?: boolean; extra?: Set<string> }, see: (line: string, where: Line) => void): void {
  for (const f of repo.files) {
    // The list of what is no problem names what it leaves out. Only keys are looked for in it.
    if (basename(f) === ".maxwatch.json" && !want.extra) continue;
    const base = basename(f), ext = base.startsWith(".env") ? ".env" : extname(base).toLowerCase();
    const doc = want.extra?.has(ext) ?? false;
    if ((!CODE.has(ext) && !CONFIG.has(ext) && !doc) || LOCKS.has(base) || /\.min\.\w+$|\.map$/.test(base)) continue;
    const body = text(repo, f, 1 << 20);
    if (!body) continue;
    const test = /(^|\/)(tests?|specs?|__tests__|__mocks__|fixtures?|mocks?|examples?|testdata)\/|[._-](test|spec|fixture|mock)s?\.|(^|\/)test_[^/]*$/i.test(f);
    const kind: Kind = test || isSample(f) ? "test" : doc ? "doc" : CONFIG.has(ext) ? "config" : "live";
    body.split("\n").forEach((line, i) => { if (line.length <= 5000 && (want.comments || !/^\s*(\/\/|#|\*|--)/.test(line))) see(line, { file: f, line: i + 1, kind }); });
  }
}
const eachLine = (repo: Repo, see: (line: string, where: Line) => void) => scanLines(repo, {}, see);
const words = (line: string) => [...line.matchAll(/[A-Za-z0-9][A-Za-z0-9._:/@-]{3,}/g)].map((m) => m[0].replace(/[.:/@-]+$/, ""));

/** Where any of these names appear as a whole word, also after a "/", as in "openai/gpt-4o". */
export function findNames(repo: Repo, names: Set<string>): Map<string, Match[]> {
  const out = new Map<string, Match[]>();
  eachLine(repo, (line, at) => {
    const hit = new Set<string>();
    for (const word of words(line)) for (const w of [word, word.slice(word.lastIndexOf("/") + 1)]) if (names.has(w)) hit.add(w);
    for (const w of hit) out.set(w, [...(out.get(w) ?? []), { repo: repo.name, ...at }]);
  });
  return out;
}

/** Where API names appear: a field such as max_tokens, or an endpoint such as v1/responses, also written client.responses.create. */
export function findApi(repo: Repo, tokens: Set<string>): Map<string, Match[]> {
  const out = new Map<string, Match[]>(), dotted = new Map<string, string>();
  for (const t of tokens) if (/^v\d+\w*\//.test(t)) dotted.set(`.${t.replace(/^v\d+\w*\//, "").replaceAll("/", ".")}.`, t);
  eachLine(repo, (line, at) => {
    const hit = new Set<string>();
    for (const word of words(line)) {
      for (let i = 0; i >= 0; ) { const part = word.slice(i); if (tokens.has(part)) hit.add(part); const next = part.search(/[./:]/); i = next < 0 ? -1 : i + next + 1; }
      const path = word.match(/v\d+\w*\/[\w/-]+/)?.[0];
      if (path) for (const t of tokens) if (path.startsWith(`${t}/`)) hit.add(t);
      if (word.includes(".")) for (const [d, t] of dotted) if (`.${word}.`.includes(d)) hit.add(t);
    }
    for (const t of hit) out.set(t, [...(out.get(t) ?? []), { repo: repo.name, ...at }]);
  });
  return out;
}

export function mentions(repo: Repo, hosts: string[]): boolean {
  if (!hosts.length) return false;
  let found = false;
  eachLine(repo, (line) => { found ||= hosts.some((h) => line.includes(h)); });
  return found;
}
