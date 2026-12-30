// Prepares a fix for one finding: its own folder and branch, the project's own checks before and after, and a pull request.
// Runs when asked, or by itself for small package updates in projects where you turned that on (auto.ts). It never touches the user's working folder, never merges and never deploys.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { checkLogins, checkSecrets, secretsIn } from "./code.js";
import { checkRoutes } from "./routes.js";
import { checkWorkflows } from "./workflows.js";
import { addWaiting, pinActions, type Changed } from "./changes.js";
import { checkCooldown } from "./cooldown.js";
import { slugOf } from "./github.js";
import { notePull } from "./history.js";
import { advisories, npmInfo, pypiInfo, type Locked } from "./net.js";
import { pickFix, privateScopes } from "./packages.js";
import { isSample, LOCKS, parseLock, readRepo } from "./repos.js";
import { isPrivate, loadConfig, loadScan, stateDir } from "./state.js";
import type { Finding } from "./types.js";
import { daysSince, isObject, quote, readJson, redact, tilde, writeJson } from "./util.js";
import { compare, isMajor, isStable, parseVersion } from "./versions.js";

// ---- Running commands. Tests swap this for one without a network.

export interface Ran { code: number | null; out: string; /** Warnings and errors. */ err?: string; missing: boolean; timedOut: boolean }
export type Run = (cmd: string, args: string[], cwd: string, input?: string, shell?: boolean) => Ran;
const MINUTES = 15;
export const run: Run = (cmd, args, cwd, input, shell) => {
  const env: NodeJS.ProcessEnv = { ...process.env, CI: "true", GIT_TERMINAL_PROMPT: "0" };
  for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"]) delete env[k];
  const r = spawnSync(cmd, args, { cwd, env, input: input ?? "", shell: shell ?? false, encoding: "utf8", timeout: MINUTES * 60000, killSignal: "SIGKILL", maxBuffer: 64 << 20 });
  const code = (r.error as NodeJS.ErrnoException | undefined)?.code;
  return { code: r.status, out: r.stdout ?? "", err: r.stderr ?? "", missing: code === "ENOENT", timedOut: code === "ETIMEDOUT" };
};

/** A reason to stop, in words for the user. */
export class Stop extends Error {}
export const stop = (why: string): never => { throw new Stop(why); };
const all = (r: Ran) => `${r.out}${r.err ? `\n${r.err}` : ""}`;
const lastLines = (r: Ran, n = 12) => all(r).trim().split("\n").slice(-n).map((l) => `     ${quote(redact(l), 200)}`).join("\n");

// ---- What a finding needs

export interface Route { kind: "package" | "change" | "hand" | "no"; why: string; /** For a change that isn't a package update. */ change?: "pin" | "wait"; name?: string; from?: string; to?: string; ecosystem?: "npm" | "PyPI" }
const NAME = /^(?:@[\w-][\w.-]*\/)?\w[\w.-]*$/;

export function route(f: Finding): Route {
  if (f.outcome === "unknown") return { kind: "no", why: "Nothing to fix: this could not be checked. Run the check again." };
  if (f.id.startsWith("samples:")) return { kind: "no", why: "Nothing to fix: these packages are only in sample files, which the project doesn't install." };
  if (f.id.startsWith("left:")) return { kind: "no", why: "This is not in a project. The user makes a new key, switches the old one off, and clears the place the finding names." };
  if (f.id === "waiting:exceptions") return { kind: "no", why: "These are choices in your settings, not a problem to fix. The finding says what to look at." };
  if (f.id === "waiting:packages") return { kind: "change", change: "wait", why: "Watch can add a waiting time of one day to the project's own settings, so that it counts for everyone who works on it. For all your projects at once, use the line in your own settings that the finding names." };
  if (f.outcome === "wait") return { kind: "no", why: "Too new. Wait until Watch lists it as an update." };
  if (f.check === "tooling") return { kind: "no", why: "This is part of your Claude setup or a command-line tool, not a project. Plugin updates and changed items go through approve, in your own terminal." };
  const m = f.id.match(/^security:(npm|PyPI):(.+)@([^@]+)$/);
  if (m) {
    const r = { ecosystem: m[1] as "npm" | "PyPI", name: m[2], from: m[3], to: f.available };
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
/** Findings that would show outsiders a way in. */
const sensitive = (f: Finding) => /^(?:workflow:(?!.*:unpinned$)|(?:secret|login|route|database|front|env|cross|html|record|files|keys|keys-test|scripts|scripts-start):)/.test(f.id);

/** The watched projects a finding is about. */
export function projects(f: Finding, repos: string[], only?: string): string[] {
  if (only) return repos.filter((r) => r === only);
  const at = f.id.match(/^(?:secret|login|route|workflow|database|front|env|cross|html|record):(.+)$/)?.[1];
  if (at) return repos.filter((r) => at.startsWith(`${r}:`));
  if (f.id === "waiting:packages") return repos.filter((r) => f.entries?.some((e) => e.startsWith(`${basename(r)} (`) || e.startsWith(`${basename(r)}/`)));
  const names = new Set([...(f.scopes ?? []), ...(f.matches ?? []).map((m) => m.repo), ...(f.id.startsWith("major:") ? [f.item] : [])]);
  return repos.filter((r) => names.has(basename(r)));
}

const inGit = (folder: string) => { for (let d = folder; ; d = dirname(d)) { if (existsSync(join(d, ".git"))) return true; if (dirname(d) === d) return false; } };
/** Why a fix can't start in any project of a finding, or undefined. The same rule as origin() below, without running git: a report asks it for every finding. */
export function noStart(f: Finding, repos = loadConfig().repos): string | undefined {
  const mine = projects(f, repos);
  return mine.length && !mine.some(inGit) ? "the project's folder isn't in git, so there is no branch to put a fix on. If the repository is a folder inside it, watch that folder too" : undefined;
}

// ---- The project's own checks

export interface Check { dir: string; label: string; cmd: string[]; shell?: boolean }
export type Result = "passed" | "failed" | "timed out" | "not run";
const WANTED = ["test", "lint", "typecheck", "type-check", "check-types", "build"];
/** A build that also changes a database or goes live must never run as a check. */
const RISKY = /migrat|deploy|publish|\brelease\b|db[: ]push|db[: ]seed|db[: ]reset|--prod\b/i;

function scriptText(scripts: Record<string, unknown>, name: string, seen = new Set<string>()): string {
  if (seen.has(name)) return "";
  seen.add(name);
  const own = ["pre" + name, name, "post" + name].map((n) => scripts[n]).filter((x): x is string => typeof x === "string").join("\n");
  return [own, ...Object.keys(scripts).filter((n) => new RegExp(`(?:run|run-s|run-p|npm|pnpm|yarn|bun|npm-run-all|concurrently)\\b[^\\n]*(?<![\\w:-])${n.replace(/[$.*+?()[\]{}|^\\]/g, "\\$&")}(?![\\w:-])`).test(own)).map((n) => scriptText(scripts, n, seen))].join("\n");
}

type Manager = "npm" | "pnpm" | "yarn" | "bun" | "uv" | "poetry";
const MANAGER: Record<string, Manager> = { "package-lock.json": "npm", "npm-shrinkwrap.json": "npm", "pnpm-lock.yaml": "pnpm", "yarn.lock": "yarn", "bun.lock": "bun", "uv.lock": "uv", "poetry.lock": "poetry" };
const folderOf = (f: string) => (dirname(f) === "." ? "" : dirname(f));
/** The nearest of these files at or above a folder. */
function nearest(files: string[], from: string, want: (base: string) => boolean): string | undefined {
  for (let d = from; ; d = folderOf(d)) { const hit = files.find((f) => folderOf(f) === d && want(basename(f))); if (hit || !d) return hit; }
}

const install = (root: string, lock: string): string[] => {
  switch (MANAGER[basename(lock)]) {
    case "npm": return ["npm", "ci", "--no-audit", "--no-fund"];
    case "pnpm": return ["pnpm", "install", "--frozen-lockfile"];
    case "yarn": return ["yarn", "install", readFileSync(join(root, lock), "utf8").includes("__metadata:") ? "--immutable" : "--frozen-lockfile"];
    case "bun": return ["bun", "install", "--frozen-lockfile"];
    case "uv": return ["uv", "sync", "--frozen"];
    default: return ["poetry", "install"];
  }
};

/** Which checks the project has, near the files the finding is about. Decided once, before anything changes. */
export function findChecks(root: string, files: string[], near: string[]): { installs: Check[]; checks: Check[]; skipped: string[] } {
  const real = files.filter((f) => !isSample(f)), locks = new Set<string>(), manifests = new Set<string>(), skipped: string[] = [], checks: Check[] = [];
  for (const f of near.length ? near : [""]) {
    const at = f ? folderOf(f) : "", lock = LOCKS.has(basename(f)) ? f : nearest(real, at, (b) => LOCKS.has(b)), manifest = nearest(real, at, (b) => b === "package.json");
    if (manifest) manifests.add(manifest);
    if (lock) { locks.add(lock); const top = nearest(real, folderOf(lock), (b) => b === "package.json"); if (top) manifests.add(top); }
  }
  for (const m of manifests) {
    const scripts = (readJson(join(root, m)) ?? {}).scripts, lock = nearest(real, folderOf(m), (b) => LOCKS.has(b) && !["uv", "poetry"].includes(MANAGER[b])), pm = lock ? MANAGER[basename(lock)] : "npm";
    if (!isObject(scripts)) continue;
    for (const s of WANTED) {
      if (typeof scripts[s] !== "string" || /no test specified/.test(scripts[s])) continue;
      const label = `${folderOf(m) ? `${folderOf(m)}: ` : ""}${s}`;
      if (RISKY.test(scriptText(scripts, s))) { skipped.push(`${label} (it may deploy, publish or change a database)`); continue; }
      checks.push({ dir: folderOf(m), label, cmd: [pm, "run", s] });
    }
  }
  const python = [...locks].find((l) => ["uv", "poetry"].includes(MANAGER[basename(l)]));
  if (python && real.some((f) => /(^|\/)(?:test_[^/]+|[^/]+_test)\.py$/.test(f))) checks.push({ dir: folderOf(python), label: "pytest", cmd: MANAGER[basename(python)] === "uv" ? ["uv", "run", "--frozen", "pytest"] : ["poetry", "run", "pytest"] });
  return { installs: [...locks].map((l) => ({ dir: folderOf(l), label: `install (${l})`, cmd: install(root, l) })), checks, skipped };
}

// ---- Updating one package

const SECTIONS = ["dependencies", "devDependencies", "optionalDependencies"];
/** Changes one package's version in a package.json, and nothing else in the file. */
export function setVersion(body: string, name: string, to: (range: string) => string | null): string {
  let out = body;
  for (const s of SECTIONS) {
    const open = out.search(new RegExp(`"${s}"\\s*:\\s*\\{`));
    if (open < 0) continue;
    const from = out.indexOf("{", open), end = out.indexOf("}", from);
    const part = out.slice(from, end).replace(new RegExp(`("${name.replace(/[.]/g, "\\.")}"\\s*:\\s*")([^"]*)(")`), (all, a: string, range: string, z: string) => { const v = to(range); return v === null ? all : `${a}${v}${z}`; });
    out = out.slice(0, from) + part + out.slice(end);
  }
  return out;
}
const PLAIN = /^([~^=v]?)(\d+\.\d+\.\d+[\w.+-]*)$/;
export const has = (root: string, lock: string, r: Route, version = r.from!) => parseLock(lock, readFileSync(join(root, lock), "utf8")).all.some((p) => p.name.toLowerCase() === r.name!.toLowerCase() && p.version === version);

const versionsIn = (root: string, lock: string, r: Route) => parseLock(lock, readFileSync(join(root, lock), "utf8")).all.filter((p) => p.name.toLowerCase() === r.name!.toLowerCase()).map((p) => p.version);
/** Writes the lock file again without installing anything. */
const RELOCK = {
  npm: ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"], pnpm: ["install", "--lockfile-only", "--ignore-scripts", "--no-frozen-lockfile"],
  yarn: ["install", "--mode=update-lockfile", "--no-immutable"], bun: ["install", "--lockfile-only", "--ignore-scripts"],
};

/** Which packages ask for this one, from an npm lock file. */
function wantedBy(root: string, lock: string, name: string): string[] {
  const packages = readJson(join(root, lock))?.packages;
  if (!isObject(packages)) return [];
  return Object.entries(packages).flatMap(([p, v]) => { const range = isObject(v) && isObject(v.dependencies) ? v.dependencies[name] : undefined; return p && typeof range === "string" && isObject(v) ? [`${p.slice(p.lastIndexOf("node_modules/") + 13)} ${v.version} wants ${range}`] : []; });
}

/** Moves the package to the fixed version. Returns why it couldn't, or null. Nothing downloaded is run. */
export function applyPackage(root: string, files: string[], r: Route, go: Run): string | null {
  const real = files.filter((f) => !isSample(f)), locks = real.filter((f) => LOCKS.has(basename(f)) && (r.ecosystem === "PyPI") === ["uv", "poetry"].includes(MANAGER[basename(f)]) && has(root, f, r));
  const write = (f: string, body: string) => writeFileSync(join(root, f), body), read = (f: string) => readFileSync(join(root, f), "utf8");
  let done = 0;
  if (r.ecosystem === "PyPI") for (const f of real.filter((x) => /(^|\/)requirements[\w.-]*\.txt$/.test(x))) {
    const old = read(f), now = old.replace(new RegExp(`^(\\s*${r.name!.replace(/[-_.]+/g, "[-_.]+")}(?:\\[[^\\]]*\\])?\\s*==\\s*)${r.from!.replace(/[.+]/g, "\\$&")}(?![\\w.+!-])`, "gim"), `$1${r.to}`);
    if (old === now) continue;
    if (/--hash=/.test(old)) return `${f} pins file hashes, so it has to be made again with the tool that wrote it`;
    write(f, now); done++;
  }
  for (const lock of locks) {
    const pm = MANAGER[basename(lock)], cwd = join(root, folderOf(lock)), was = new Set(versionsIn(root, lock, r));
    const tool = (args: string[]): string | null => { const x = go(pm, args, cwd); return x.missing ? `${pm} is not installed here` : x.code === 0 ? null : `${pm} ${args[0]} stopped with an error:\n${lastLines(x)}`; };
    if (pm === "uv") { const e = tool(["lock", "--upgrade-package", `${r.name}==${r.to}`]); if (e) return e; }
    else if (pm === "poetry") { const e = tool(["update", r.name!, "--lock"]); if (e) return e; }
    else {
      if (pm === "yarn") {
        if (!/^__metadata:/m.test(read(lock))) return `${lock} is from Yarn 1, which can't change a lock file without installing the packages first`;
        // Yarn keeps these in step only when it installs.
        if (files.some((f) => /(^|\/)(?:\.pnp\.c?js$|\.yarn\/cache\/)/.test(f))) return "the project keeps Yarn's installed packages in git, so they have to be changed with it";
      }
      const relock = () => tool(RELOCK[pm]);
      const manifests = real.filter((f) => basename(f) === "package.json" && nearest(real, folderOf(f), (b) => LOCKS.has(b)) === lock), before = new Map<string, string>();
      for (const f of manifests) {
        const ranges: string[] = [], old = read(f);
        setVersion(old, r.name!, (x) => { ranges.push(x); return null; });
        if (!ranges.length) continue;
        const odd = ranges.find((x) => { const m = x.match(PLAIN); return !m || (isMajor(m[2], r.to!) && compare(m[2], r.to!)! < 0); });
        if (odd) return `${f} asks for ${r.name} as "${quote(odd, 60)}", which Watch won't change by itself`;
        if (ranges.some((x) => compare(x.match(PLAIN)![2], r.to!)! < 0)) before.set(f, old);
      }
      if (before.size) {
        // First the exact version, so the lock file gets the one that was reviewed and not the newest. Then the range as it was written.
        const older = (x: string) => compare(x.match(PLAIN)![2], r.to!)! < 0;
        for (const [f, old] of before) write(f, setVersion(old, r.name!, (x) => (older(x) ? r.to! : null)));
        let e = relock(); if (e) return e;
        for (const [f, old] of before) write(f, setVersion(old, r.name!, (x) => (older(x) ? `${x.match(PLAIN)![1]}${r.to}` : null)));
        e = relock(); if (e) return e;
      }
      const deep = pm === "npm" ? ["update", r.name!, "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"] : pm === "yarn" ? ["up", "-R", r.name!, "--mode=update-lockfile"] : pm === "bun" ? ["update", r.name!, "--lockfile-only", "--ignore-scripts"] : null;
      if (deep && has(root, lock, r)) { const e = tool(deep); if (e) return e; }
    }
    // A loose range, such as ">=1", lets a package jump to the next major version.
    const jump = versionsIn(root, lock, r).find((v) => !was.has(v) && isMajor(r.from!, v));
    if (jump) return `${r.name} would go to ${jump}, a major version`;
    if (has(root, lock, r)) { const by = pm === "npm" ? wantedBy(root, lock, r.name!) : []; return `${pm === "poetry" ? "the project or " : ""}other packages still hold ${r.name} at ${r.from}${by.length ? `: ${by.slice(0, 6).map((x) => quote(x, 120)).join("; ")}` : ""}`; }
    done++;
  }
  return done ? null : "it isn't pinned in a file Watch can change";
}

// ---- A fix in progress

export interface Fix {
  name: string; finding: Finding; project: string; dir: string; prefix: string; branch: string; base: string; baseBranch: string; github?: string; auto: boolean; /** The version it moved to. Another package's range can give a newer one than the smallest fix. */ now?: string;
  installs: Check[]; checks: Check[]; skipped: string[]; before: Record<string, Result>; locked: string[]; scripts: string[]; started: string;
  /** The exact content that was tested. */
  tested?: { tree: string; after: Record<string, Result>; notes: string[]; clean: boolean };
  pr?: string;
  /** The other findings this fix covers, when Watch started it by itself. */
  also?: Finding[];
  /** What Watch wrote and what it left for a person, when it wasn't a package update. */
  changed?: Changed;
  /** Set when nobody typed a command for it. */
  alone?: boolean;
}
const store = () => join(stateDir(), "fixes.json");
export const load = (): Fix[] => { const x = readJson<unknown>(store()); return Array.isArray(x) ? (x as Fix[]) : []; };
export const save = (f: Fix) => writeJson(store(), [...load().filter((x) => x.name !== f.name), f]);
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/\.{2,}/g, ".").replace(/^[-.]+|[-.]+$/g, "").slice(0, 50).replace(/[-.]+$/, "");
const key = (p: Locked) => `${p.ecosystem}:${p.name}@${p.version}`;
export const real = (ps: Locked[]) => ps.filter((p) => !p.sample).map(key);

/** The versions of the package that are left, without those that were older to begin with. */
export const nowAt = (root: string, r: Route) => [...new Set(readRepo(root).locked.filter((p) => !p.sample && p.ecosystem === r.ecosystem && p.name.toLowerCase() === r.name!.toLowerCase() && (compare(p.version, r.to!) ?? 0) >= 0).map((p) => p.version))].join(", ") || r.to!;

/** Newly installed packages that run something while installing, from npm lock files. */
export function installScripts(root: string, files: string[]): string[] {
  return files.filter((f) => MANAGER[basename(f)] === "npm" && !isSample(f)).flatMap((f) => { const ps = readJson(join(root, f))?.packages; return isObject(ps) ? Object.entries(ps).filter(([p, v]) => p && isObject(v) && v.hasInstallScript).map(([p, v]) => `${p.slice(p.lastIndexOf("node_modules/") + 13)}@${(v as { version?: string }).version}`) : []; });
}

export function gitIn(go: Run, cwd: string) {
  const maybe = (...args: string[]): string | null => { const r = go("git", args, cwd); return r.code === 0 ? r.out.trim() : null; };
  return { maybe, must: (...args: string[]): string => { const r = go("git", args, cwd); return r.code === 0 ? r.out.trim() : stop(`git ${args[0]} failed:\n${lastLines(r)}`); } };
}

export function runChecks(fix: Fix, when: "before" | "after", go: Run, say: (s: string) => void): Record<string, Result> {
  const out: Record<string, Result> = {}, logs = join(stateDir(), "fixes", `${fix.name}-logs`);
  mkdirSync(logs, { recursive: true, mode: 0o700 });
  let ready = true;
  for (const c of [...fix.installs, ...fix.checks]) {
    const setup = fix.installs.includes(c), at = join(fix.dir, fix.prefix, c.dir);
    if (!setup && !ready) { out[c.label] = "not run"; continue; }
    const r = c.shell ? go(c.cmd[0], [], at, undefined, true) : go(c.cmd[0], c.cmd.slice(1), at);
    out[c.label] = r.missing ? "not run" : r.timedOut ? "timed out" : r.code === 0 ? "passed" : "failed";
    const log = join(logs, `${when}-${slug(c.label)}.log`);
    writeFileSync(log, all(r), { mode: 0o600 });
    say(`  ${c.label}: ${r.missing ? `not run, ${c.cmd[0]} is not installed here` : out[c.label]}${["failed", "timed out"].includes(out[c.label]) ? `. Log: ${tilde(log)}` : ""}`);
    if (setup && out[c.label] !== "passed") ready = false;
  }
  return out;
}
/** Git looks in the folders above when a copy is damaged. Never run anything on what it finds there. */
export function own(fix: Fix, go: Run): ReturnType<typeof gitIn> {
  const g = gitIn(go, fix.dir), top = existsSync(join(fix.dir, ".git")) ? g.maybe("rev-parse", "--show-toplevel") : null;
  if (!top || realpathSync(top) !== realpathSync(fix.dir) || dirname(fix.dir) !== join(stateDir(), "fixes")) stop(`Watch's copy in ${tilde(fix.dir)} is missing or damaged. Look at it, then remove it.`);
  return g;
}
/** Throws Watch's own copy away with everything in it, and its branch if that was never pushed. */
export function discard(fix: Pick<Fix, "name" | "project" | "dir" | "branch">, go: Run): void {
  if (dirname(fix.dir) !== join(stateDir(), "fixes") || !fix.branch.startsWith("watch/")) stop(`Not Watch's own copy: ${tilde(fix.dir)}`);
  const g = gitIn(go, fix.project);
  if (existsSync(fix.dir)) g.maybe("worktree", "remove", "--force", fix.dir);
  g.maybe("worktree", "prune");
  if (g.maybe("rev-parse", "--verify", "-q", `refs/remotes/origin/${fix.branch}`) === null) g.maybe("branch", "-D", fix.branch);
  rmSync(`${fix.dir}-logs`, { recursive: true, force: true });
  writeJson(store(), load().filter((x) => x.name !== fix.name));
}
/** Puts the folder back to what is staged, after checks that write files. Only ever used in Watch's own copy. */
export function tidy(fix: Fix, go: Run): void { const g = own(fix, go); g.must("checkout-index", "-a", "-f"); g.must("clean", "-fdq"); }

export const worse = (before: Record<string, Result>, after: Record<string, Result>) => Object.keys(after).filter((k) => after[k] !== "passed" && before[k] === "passed");

// ---- Commands

export interface Tools { run?: Run; fetch?: typeof fetch; say?: (s: string) => void }

function pick(n: string): Finding {
  const s = loadScan();
  if (!s) return stop("Nothing has been checked yet. Run a check first.");
  return (/^\d+$/.test(n) ? s.findings[Number(n) - 1] : undefined) ?? stop(`No finding ${quote(n, 20)} in the last check. See: list`);
}
function target(f: Finding, only?: string): string {
  const repos = loadConfig().repos, found = projects(f, repos, only);
  if (found.length === 1) return found[0];
  return stop(only ? `Not a watched project: ${tilde(only)}` : `Say which project, with --in <folder>:\n${(found.length ? found : repos).map((r) => `  ${tilde(r)}`).join("\n")}`);
}

/** "Fixed in" says where one problem ends. That release can be withdrawn or have a problem of its own, so take the first one after it that has neither. */
export async function goodVersion(f: Finding, get: typeof fetch, minDays = 0): Promise<{ finding: Finding; why?: string; young?: boolean }> {
  const r = route(f);
  if (r.kind !== "package") return { finding: f };
  const info = await (r.ecosystem === "npm" ? npmInfo(r.name!, get) : pypiInfo(r.name!, get));
  if (!info.ok) return stop(`Could not look up the versions of ${r.name}: ${info.error}. Try again later.`);
  const list = info.value.versions.filter((v) => isStable(v.version) && !isMajor(r.from!, v.version) && (compare(v.version, r.to!) ?? -1) >= 0).sort((a, b) => compare(a.version, b.version) ?? 0), old = (v: { date?: string }) => !minDays || (v.date !== undefined && daysSince(v.date) >= minDays), usable = list.filter((v) => !v.deprecated && old(v)).slice(0, 100);
  if (!usable.length && list.some((v) => !v.deprecated)) return { finding: { ...f, available: undefined }, why: `The fixed version of ${r.name} is less than a day old.`, young: true };
  const a = usable.length ? await advisories(usable.map((v) => ({ ecosystem: r.ecosystem!, name: r.name!, version: v.version })), pickFix, get) : null;
  if (a && !a.ok) return stop(`Could not look up the versions of ${r.name}: osv.dev: ${a.error}. Try again later.`);
  if (a?.ok && a.value.incomplete) stop(`Could not look up the versions of ${r.name}: ${a.value.incomplete}. Try again later.`);
  const good = usable.find((v) => !(a?.ok && a.value.found.has(`${r.ecosystem}:${r.name}@${v.version}`)))?.version;
  if (!good) return { finding: { ...f, available: undefined }, why: `Every version of ${r.name} from ${r.to} on, up to the next major one, is withdrawn or has a known vulnerability.` };
  return { finding: { ...f, available: good }, why: good === r.to ? undefined : `Not ${r.to}, where the reported problem is fixed: ${list.find((v) => v.version === r.to)?.deprecated ? "that release is marked as withdrawn or deprecated" : "that release is not available or has a known vulnerability of its own"}.` };
}

/** Asked before the work starts, so that nobody waits for tests and then hears that there can't be a pull request. */
export function canOpen(project: string, go: Run): string {
  const url = gitIn(go, project).maybe("remote", "get-url", "origin"), github = url && slugOf(url);
  if (!github) return "Pull request: no. This project has no origin on github.com, so the fix stays on this computer.";
  const r = go("gh", ["repo", "view", github, "--json", "visibility", "--jq", ".visibility"], project);
  if (r.missing) return "Pull request: not yet. GitHub's command-line tool, gh, is not installed. Without it the fix stays on this computer.";
  if (r.code !== 0) return "Pull request: not yet. GitHub's command-line tool, gh, is signed out or can't see this project. Without it the fix stays on this computer.";
  return "Pull request: yes, with the user's own GitHub sign-in in gh.";
}

async function plan(n: string, only: string | undefined, go: Run, get: typeof fetch, say: (s: string) => void): Promise<void> {
  const { finding: f, why } = await goodVersion(pick(n), get), r = route(f);
  say(`${quote(f.item, 140)}: ${quote(f.change, 400)}`);
  if (r.kind === "no") { say(r.why); return; }
  const project = target(f, only);
  say(`Project: ${tilde(project)}`);
  if (!inGit(project)) { say(`Watch can't prepare this: ${noStart(f, [project])}.`); return; }
  if (r.kind === "package") say(`Change: ${r.name} ${r.from} to ${r.to}`);
  if (r.kind === "change") for (const e of f.entries ?? []) say(`  ${quote(e, 200)}`);
  if (why) say(why);
  say(r.why);
  if (f.source_url) say(`Source: ${f.source_url}`);
  say(canOpen(project, go));
  say(r.kind === "package" || r.kind === "change" ? "Go ahead: fix start" : "Ask first: agree the change with the user before fix start.");
}

/** Where a fix starts: the newest shared version of the project, on a branch of its own. Changes nothing yet, except that git fetches. */
export function origin(project: string, id: string, go: Run, say: (s: string) => void) {
  const here = gitIn(go, project), top = here.maybe("rev-parse", "--show-toplevel");
  if (!top) return stop(`${tilde(project)} is not in git, so there is no branch to put a fix on.`);
  const prefix = here.must("rev-parse", "--show-prefix").replace(/\/$/, ""), name = `${slug(basename(project))}-${id}`, branch = `watch/${id}`, dir = join(stateDir(), "fixes", name);
  const open = load().find((x) => x.name === name);
  if (open) stop(`Already started: ${name}, in ${tilde(open.dir)}${open.pr ? `. Pull request: ${open.pr}` : ""}. To start over: fix drop ${name}`);
  if (existsSync(dir)) stop(`${tilde(dir)} is in the way. Look at it, then move it.`);
  if (here.maybe("rev-parse", "--verify", "-q", `refs/heads/${branch}`)) stop(`The branch ${branch} exists already. Look at it first.`);

  // The newest shared version, not the user's folder, which can be behind or half finished.
  const url = here.maybe("remote", "get-url", "origin");
  let base: string, baseBranch: string;
  if (url) {
    const refs = here.maybe("ls-remote", "--symref", "origin", "HEAD", `refs/heads/${branch}`);
    if (refs === null) return stop("Could not reach the project's origin, so its newest version is unknown.");
    if (refs.includes(`refs/heads/${branch}\n`) || refs.endsWith(`refs/heads/${branch}`)) stop(`${branch} is on origin already. Someone may have prepared this fix.`);
    baseBranch = refs.match(/^ref: refs\/heads\/(\S+)\s+HEAD/m)?.[1] ?? stop("Could not tell which branch of origin is the main one.");
    here.must("fetch", "--no-tags", "origin", `+refs/heads/${baseBranch}:refs/remotes/origin/${baseBranch}`);
    base = here.must("rev-parse", `refs/remotes/origin/${baseBranch}`);
  } else { base = here.must("rev-parse", "HEAD"); baseBranch = here.maybe("symbolic-ref", "--short", "HEAD") ?? "HEAD"; say("This project has no origin, so the fix starts from its last commit and can't become a pull request."); }
  const github = url?.match(/^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1];
  const make = () => { mkdirSync(dirname(dir), { recursive: true, mode: 0o700 }); here.must("worktree", "add", "-q", "-b", branch, dir, base); }, undo = () => { here.maybe("worktree", "remove", "--force", dir); here.maybe("branch", "-D", branch); };
  return { prefix, name, branch, dir, base, baseBranch, github, make, undo };
}

async function start(n: string, only: string | undefined, extra: string[], go: Run, get: typeof fetch, say: (s: string) => void): Promise<void> {
  const { finding: f, why: chosen } = await goodVersion(pick(n), get), r = route(f);
  if (chosen) say(chosen);
  if (r.kind === "no") stop(r.why);
  const project = target(f, only), { prefix, name, branch, dir, base, baseBranch, github, make, undo } = origin(project, slug(r.kind === "package" ? `${r.name}-${r.to}` : f.item) || "fix", go, say);
  if (github && r.name) {
    const prs = go("gh", ["pr", "list", "--repo", github, "--state", "open", "--search", `${r.name} in:title`, "--json", "url,title", "--limit", "5"], project);
    let list: { url: string; title: string }[] | null = null;
    try { list = prs.code === 0 ? JSON.parse(prs.out) : null; } catch { /* unknown */ }
    say(list === null ? "Could not look for an open pull request about this package." : list.length ? `Open pull requests that may already fix this: ${list.map((p) => `${p.url} (${quote(p.title, 80)})`).join(", ")}` : "No open pull request names this package.");
  }

  make();
  const root = join(dir, prefix);
  try {
    if (!existsSync(root)) stop(`${baseBranch} on origin has no ${prefix}, so there is nothing to fix there.`);
    const repo = readRepo(root), end = f.id.match(/^(?:secret|login|route|workflow|database|front|env|cross|html|record):/) ? f.id.slice(f.id.indexOf(`${project}:`) + project.length) : "";
    const there = r.name ? real(repo.locked).includes(`${r.ecosystem}:${r.name}@${r.from}`) : end ? [...checkSecrets([repo]), ...checkLogins([repo]), ...checkRoutes([repo]), ...checkWorkflows([repo])].some((x) => x.id.endsWith(`${root}${end}`)) : true;
    if (!there) stop(repo.problems.length ? `Could not tell whether ${baseBranch} still has this: ${repo.problems.join(", ")}.` : `The newest ${baseBranch} doesn't have this problem. Your folder may be behind it, or the change isn't shared yet.`);
    const near = r.name ? repo.files.filter((x) => (LOCKS.has(basename(x)) && !isSample(x) && has(root, x, r)) || (r.ecosystem === "PyPI" && /(^|\/)requirements[\w.-]*\.txt$/.test(x))) : r.change === "wait" ? repo.files.filter((x) => LOCKS.has(basename(x)) && !isSample(x)) : [...new Set((f.matches ?? []).filter((m) => m.repo === basename(project)).map((m) => m.file))];
    const found = findChecks(root, repo.files, near);
    const fix: Fix = { name, finding: f, project, dir, prefix, branch, base, baseBranch, github, auto: false, installs: found.installs, checks: [...found.checks, ...extra.map((c) => ({ dir: "", label: c, cmd: [c], shell: true }))], skipped: found.skipped, before: {}, locked: real(repo.locked), scripts: installScripts(root, repo.files), started: new Date().toISOString() };
    say(`Working in ${tilde(root)}, on ${branch}, from ${baseBranch} at ${base.slice(0, 7)}.\nThe project's checks before the fix:`);
    // A malicious package must not be installed, not even to see what worked before.
    if (f.action === "remove") { say("  Not run, because installing this package could run it."); fix.before = {}; } else fix.before = runChecks(fix, "before", go, say);
    for (const s of fix.skipped) say(`  Skipped: ${s}`);
    if (!fix.checks.length) say("  None found. Without tests, nobody knows whether the fix breaks something.");
    tidy(fix, go);
    if (r.kind === "package") {
      const why = applyPackage(root, repo.files, r, go);
      if (why) { gitIn(go, dir).must("reset", "-q", "--hard", base); say(`Not changed by itself: ${why}.\nMake the change by hand in that folder, after agreeing it with the user. Then: fix test ${name}`); }
      else { fix.auto = true; fix.now = nowAt(root, r); say(`Updated ${r.name} to ${fix.now}. Next: fix test ${name}`); }
    } else if (r.kind === "change") {
      const x = r.change === "pin" ? pinActions(repo, go) : await addWaiting(repo, go);
      for (const l of x.left) say(`Left as it is: ${quote(l, 240)}`);
      if (!x.done.length) stop("Watch changed nothing, because each of these needs your decision.");
      fix.auto = true; fix.changed = x;
      for (const d of x.done) say(`Changed: ${quote(d, 240)}`);
      say(`Next: fix test ${name}`);
    } else say(`${r.why}\nMake the change in that folder. Then: fix test ${name}`);
    save(fix);
  } catch (e) { undo(); throw e; }
}

function current(name: string | undefined): Fix {
  const open = load();
  if (!name && open.length === 1) return open[0];
  return open.find((x) => x.name === name) ?? stop(open.length ? `Which fix?\n${open.map((x) => `  ${x.name}`).join("\n")}` : "No fix has been started.");
}

export async function check(fix: Fix, go: Run, f: typeof fetch, say: (s: string) => void): Promise<number> {
  const g = own(fix, go), root = join(fix.dir, fix.prefix), notes: string[] = [];
  delete fix.tested; save(fix);
  g.must("add", "-A");
  const tree = g.must("write-tree");
  if (tree === g.must("rev-parse", `${fix.base}^{tree}`)) stop("Nothing has been changed yet.");
  say(`Files changed:\n${g.must("diff", "--cached", "--stat", fix.base)}`);

  // Look the new packages up before anything of them is installed.
  const repo = readRepo(root), old = new Set(fix.locked), added = repo.locked.filter((p) => !p.sample && !old.has(key(p)));
  if (repo.problems.length) stop(`Could not read: ${repo.problems.join(", ")}`);
  let clean = true;
  if (added.length) {
    const own = privateScopes([fix.project]), hidden = (p: Locked) => isPrivate(p.name, [...loadConfig().private, ...own.patterns]) || (p.ecosystem === "npm" && own.everything), ask = added.filter((p) => !hidden(p));
    if (ask.length < added.length) { clean = false; notes.push(`${added.length - ask.length} new package versions are private, so they were not looked up.`); }
    const a = ask.length ? await advisories(ask, pickFix, f) : null;
    if (a && !a.ok) return stop(`Nothing was installed: osv.dev could not be asked about the new versions (${a.error}). Try again later.`);
    if (a?.ok) {
      if (a.value.incomplete) stop(`Nothing was installed: ${a.value.incomplete}. Try again later.`);
      for (const [k, list] of a.value.found) {
        if (list.some((x) => x.severity === "MALICIOUS")) stop(`Nothing was installed: ${quote(k, 120)} is reported as malicious.`);
        clean = false; notes.push(`${quote(k, 120)} has known vulnerabilities of its own: ${list.map((x) => x.id).join(", ")}.`);
      }
    }
    // Nobody is there to look, so a version from the last day waits. Stolen packages are mostly found in their first hours.
    if (fix.alone) for (const p of ask) {
      const info = await (p.ecosystem === "npm" ? npmInfo(p.name, f) : pypiInfo(p.name, f)), date = info.ok ? info.value.versions.find((v) => v.version === p.version)?.date : undefined;
      if (!date) stop(`Nothing was installed: the age of ${quote(key(p), 120)} is unknown.`);
      else if (daysSince(date) < 1) stop(`Nothing was installed: ${quote(key(p), 120)} is less than a day old.`);
    }
    const scripts = installScripts(root, repo.files).filter((x) => !fix.scripts.includes(x) && added.some((p) => key(p) === `npm:${x}`));
    if (scripts.length) notes.push(`These new versions run a script when installed: ${scripts.map((x) => quote(x, 80)).join(", ")}.`);
  }
  const left = real(repo.locked);
  for (const r of [fix.finding, ...(fix.also ?? [])].map(route)) if (r.name && left.includes(`${r.ecosystem}:${r.name}@${r.from}`)) stop(`${r.name} ${r.from} is still there.`);

  if (fix.changed) {
    // The same check that found it looks again.
    const again = route(fix.finding).change === "pin" ? checkWorkflows([repo]).find((x) => x.id.endsWith(":unpinned")) : (await checkCooldown([repo])).find((x) => x.id === "waiting:packages"), open = again?.entries?.length ?? 0;
    if (open > fix.changed.left.length) stop("Watch's own check still finds what this was meant to fix.");
  }

  say("The project's checks after the fix:");
  const after = runChecks(fix, "after", go, say), bad = worse(fix.before, after);
  tidy(fix, go);
  for (const n of notes) say(n);
  fix.tested = { tree, after, notes, clean };
  save(fix);
  if (bad.length) { say(`Worked before the fix and doesn't now: ${bad.join(", ")}. Correct the fix and test again, or stop. No pull request can be opened like this.`); return 1; }
  say(`Nothing that worked before is broken.${clean ? "" : " Because of the notes above, the pull request will be a draft. Tell the user about them first."} Next: fix pr ${fix.name}`);
  return 0;
}

const WHY = {
  pin: "Each action now names the exact commit that its version stood for when this was prepared, so the same code keeps running and nobody can swap it. Updates no longer arrive by themselves: Dependabot and Renovate can propose them, and read the version in the comment. If an action had already been tampered with, this keeps that code, so look at the release if you have a doubt.",
  wait: "New package versions now wait a day before anyone who works on this project installs them, because most stolen packages are found within hours. An urgent fix waits too. Everyone, and the build server, needs a version of the package manager that knows the setting: npm 11.10, pnpm 10.16, Yarn 4.10, Bun 1.3, uv 0.9.17 or Poetry 2.4. An older uv or Yarn stops with an error, and the others may ignore it.",
};

export function prBody(fix: Fix, note: string | undefined, files: string[], added: string[], removed: string[]): string {
  const f = fix.finding, t = fix.tested!, repo = basename(fix.project), every = [f, ...(fix.also ?? [])], out = ["## What this fixes", ""];
  if (every.length === 1) out.push(`${quote(f.item, 140)}: ${quote(f.change, 400)}`, ...(f.source_url ? ["", `Source: ${f.source_url}`] : []));
  else out.push("| Package | Fixed in | Problem |", "| --- | --- | --- |", ...every.map((x) => `| ${quote(x.item, 140)} | ${quote(x.available, 60)} | ${quote(x.change, 200)}${x.source_url ? ` ([source](${x.source_url}))` : ""} |`));
  const where = (f.matches ?? []).filter((m) => m.repo === repo).slice(0, 10);
  if (where.length) out.push("", `Found in: ${where.map((m) => `${quote(m.file, 160)}:${m.line}`).join(", ")}`);
  if (fix.changed) {
    out.push("", "## What changed", "", ...fix.changed.done.map((x) => `- ${quote(x, 240)}`), "", WHY[route(f).change!]);
    if (fix.changed.left.length) out.push("", "Left as they are:", "", ...fix.changed.left.map((x) => `- ${quote(x, 240)}`));
  }
  if (note) out.push("", note.trim());
  if (added.length || removed.length) {
    const some = (xs: string[]) => xs.slice(0, 30).map((x) => quote(x.replace(/^\w+:/, ""), 100)).join(", ") + (xs.length > 30 ? `, and ${xs.length - 30} more` : "");
    out.push("", "## Package versions", "", ...(removed.length ? [`- Gone: ${some(removed)}`] : []), ...(added.length ? [`- New: ${some(added)}`] : []));
  }
  out.push("", "## Checks", "");
  const labels = [...fix.installs, ...fix.checks].map((c) => c.label);
  if (labels.length) out.push("| Check | Before | After |", "| --- | --- | --- |", ...labels.map((l) => `| ${quote(l, 80)} | ${fix.before[l] ?? "not run"} | ${t.after[l] ?? "not run"} |`));
  if (!fix.checks.length) out.push(`${labels.length ? "\n" : ""}No tests, lint or build were found, so nothing shows whether this breaks something.`);
  else if (!tested(fix)) out.push("", "No test of this project passed on this change, so check by hand that it works.");
  for (const s of fix.skipped) out.push("", `Not run: ${quote(s, 200)}`);
  const tests = files.filter((x) => /(^|\/)(tests?|specs?|__tests__|e2e)\/|[._-](test|spec)\.|(^|\/)test_[^/]*$/i.test(x));
  if (tests.length) out.push("", `This also changes tests: ${tests.slice(0, 10).map((x) => quote(x, 120)).join(", ")}`);
  for (const n of t.notes) out.push("", quote(n, 400));
  out.push("", "---", `Prepared ${fix.alone ? "automatically " : ""}with [MaxWatch](https://github.com/maxme-dev/maxwatch). Read it before you merge. Merging may put a site live.`);
  return out.join("\n") + "\n";
}
const tested = (fix: Fix) => fix.checks.some((c) => /(^|: )test$|^pytest$/.test(c.label) && fix.tested?.after[c.label] === "passed");

export function pullRequest(fix: Fix, title: string | undefined, note: string | undefined, go: Run, say: (s: string) => void): void {
  if (fix.pr) stop(`It has a pull request already: ${fix.pr}`);
  const g = own(fix, go), r = route(fix.finding), t = fix.tested ?? stop(`Test it first: fix test ${fix.name}`);
  const head = title ?? (fix.auto && fix.also?.length ? `Update ${fix.also.length + 1} packages with known vulnerabilities` : fix.changed ? (r.change === "pin" ? "Fix the versions of outside GitHub Actions" : "Wait a day before installing new package versions") : fix.auto ? `Update ${r.name} from ${r.from} to ${fix.now ?? r.to}` : stop('Give it a title: --title "..."'));
  if (worse(fix.before, t.after).length) stop(`Worked before the fix and doesn't now: ${worse(fix.before, t.after).join(", ")}. Nothing was pushed.`);
  if (g.must("symbolic-ref", "--short", "HEAD") !== fix.branch) stop(`The folder is no longer on ${fix.branch}.`);
  if (g.maybe("diff", "--quiet") === null || g.must("ls-files", "--others", "--exclude-standard") || g.must("write-tree") !== t.tree) stop(`Something changed after the test. Run it again: fix test ${fix.name}`);
  const diff = g.must("diff", "--cached", "--no-ext-diff", "--no-textconv", fix.base), lines = [...diff.split("\n").filter((l) => l.startsWith("+")), head, note ?? ""];
  if (lines.some((l) => secretsIn(l).some((s) => s.sure))) stop("The change or its text holds what looks like a real key. Nothing was committed or pushed.");
  // A public commit shows its author's address for good. Use it only if this project's history shows it already.
  const seen = fix.github ? go("gh", ["repo", "view", fix.github, "--json", "visibility", "--jq", ".visibility"], fix.dir) : undefined;
  const hidden = seen?.code === 0 && /^(?:PRIVATE|INTERNAL)$/.test(seen.out.trim()), as: string[] = [];
  const shown = (email: string) => /@users\.noreply\.github\.com$/.test(email) || (g.maybe("log", "--format=%ae%n%ce", fix.base) ?? "").split("\n").includes(email);
  if (seen?.code === 0 && !hidden && !shown(g.maybe("config", "user.email") ?? "")) {
    const me = go("gh", ["api", "user", "--jq", '"\\(.id)+\\(.login)@users.noreply.github.com"'], fix.dir).out.trim();
    if (!/^\d+\+[\w-]+(?:\[bot\])?@users\.noreply\.github\.com$/.test(me)) stop("This project is public and your git address isn't in it yet. Watch could not get your GitHub no-reply address, so it committed nothing. Set one for this project: git config user.email <address>");
    as.push("-c", `user.email=${me}`); say("The project is public, so the commit uses your GitHub no-reply address.");
  }
  if (g.must("rev-parse", "HEAD^{tree}") !== t.tree) g.must(...as, "commit", "-q", "-m", head, "-m", "Prepared with MaxWatch.");
  if (g.must("rev-parse", "HEAD^{tree}") !== t.tree) stop(`A commit hook changed the files. Test again: fix test ${fix.name}`);

  const kept = `The fix is committed on ${fix.branch}, on this computer only.`;
  if (!fix.github) return say(`${kept} This project has no origin on github.com, so Watch can't open a pull request.`);
  if (seen!.code !== 0) stop(`${kept} ${seen!.missing ? "GitHub's command-line tool, gh, is not installed." : `GitHub could not be asked about the project:\n${lastLines(seen!)}`}`);
  if (!hidden && g.must("log", "--format=%ae%n%ce", `${fix.base}..HEAD`).split("\n").some((e) => !shown(e))) stop(`${kept} It was not pushed: a commit on it shows an email address that this public project doesn't have yet.`);
  if (sensitive(fix.finding) && !hidden) return say(`${kept} It was not pushed: the project is public, and a pull request would show everyone the problem before it is fixed. Merge it yourself, or use a private security advisory on GitHub.`);

  const repo = readRepo(join(fix.dir, fix.prefix)), now = real(repo.locked), files = g.must("diff", "--name-only", fix.base, "HEAD").split("\n");
  const body = prBody(fix, note, files, now.filter((x) => !fix.locked.includes(x)), fix.locked.filter((x) => !now.includes(x)));
  // Ready for review only when Watch made the change itself and a test ran. Everything else needs a closer look.
  const draft = !fix.auto || !t.clean || !tested(fix) || Object.values(t.after).some((x) => x !== "passed");
  g.must("push", "origin", `refs/heads/${fix.branch}:refs/heads/${fix.branch}`);
  const made = go("gh", ["pr", "create", "--repo", fix.github, "--base", fix.baseBranch, "--head", fix.branch, "--title", head, "--body-file", "-", ...(draft ? ["--draft"] : [])], fix.dir, body);
  const link = made.out.match(/https:\/\/github\.com\/\S+\/pull\/\d+/)?.[0];
  if (made.code !== 0 || !link) return stop(`The branch ${fix.branch} was pushed, but the pull request could not be opened:\n${lastLines(made)}`);
  fix.pr = link; save(fix);
  notePull(link, fix.project, [fix.finding, ...(fix.also ?? [])], fix.alone, fix.changed ? r.change : fix.auto ? "package" : "hand", g.must("rev-parse", "HEAD"));
  say(`${draft ? "Draft pull request" : "Pull request"}: ${link}\nMerging is up to the user. Afterwards: fix drop ${fix.name}`);
}

function drop(fix: Fix, go: Run, say: (s: string) => void): void {
  const g = gitIn(go, fix.project);
  if (existsSync(fix.dir)) {
    const inner = own(fix, go);
    if (inner.must("status", "--porcelain")) stop(`It has changes that aren't committed. To throw them away, in your own terminal: git -C ${tilde(fix.project)} worktree remove --force ${tilde(fix.dir)}`);
    g.must("worktree", "remove", fix.dir);
  } else g.maybe("worktree", "prune");
  const empty = g.maybe("rev-parse", `refs/heads/${fix.branch}`) === fix.base;
  if (empty) g.maybe("branch", "-D", fix.branch);
  rmSync(`${fix.dir}-logs`, { recursive: true, force: true });
  writeJson(store(), load().filter((x) => x.name !== fix.name));
  say(`Removed Watch's copy.${empty ? "" : ` The branch ${fix.branch} is still in the project.`}`);
}

export async function fix(args: string[], tools: Tools = {}): Promise<number> {
  const go = tools.run ?? run, say = tools.say ?? ((s: string) => console.log(s)), extra: string[] = [], rest: string[] = [];
  let only: string | undefined, title: string | undefined, note: string | undefined;
  try {
    for (let i = 0; i < args.length; i++) {
      if (!args[i].startsWith("--")) { rest.push(args[i]); continue; }
      const v = args[++i] ?? stop(`${args[i - 1]} needs a value.`);
      if (args[i - 1] === "--in") only = v; else if (args[i - 1] === "--run") extra.push(v); else if (args[i - 1] === "--title") title = v; else if (args[i - 1] === "--note") note = v; else stop(`Unknown option: ${args[i - 1]}`);
    }
    const [what, id] = rest;
    if ((what === "plan" || what === "start") && !id) stop(`Which finding? fix ${what} <number>`);
    switch (what) {
      case "plan": await plan(id, only, go, tools.fetch ?? fetch, say); return 0;
      case "start": await start(id, only, extra, go, tools.fetch ?? fetch, say); return 0;
      case "test": return await check(current(id), go, tools.fetch ?? fetch, say);
      case "pr": pullRequest(current(id), title, note, go, say); return 0;
      case "drop": drop(current(id), go, say); return 0;
      case "list": { const open = load(); say(open.length ? open.map((x) => `${x.name}: ${x.pr ?? (x.tested ? "tested" : "started")}, in ${tilde(x.dir)}`).join("\n") : "No fix has been started."); return 0; }
      default: return stop("Use: fix plan <number>, fix start <number>, fix test, fix pr, fix drop or fix list");
    }
  } catch (e) { if (!(e instanceof Stop)) throw e; console.error(e.message); return 1; }
}
