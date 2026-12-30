// Two changes that Watch makes by itself besides package updates: the fixed version of an outside GitHub Action, and a waiting time for new package versions.
// Both write a line that follows from facts. Where something has to be decided, they leave the file alone and say why.
import { existsSync, lstatSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { installed, projectLocks, waiting, type Tool, type Version } from "./cooldown.js";
import type { Run } from "./fix.js";
import { parseLock, sourceText, type Repo } from "./repos.js";
import { readJson } from "./util.js";
import { compare } from "./versions.js";
import { loose, owner, parts, workflowFiles, type Use } from "./workflows.js";

export interface Changed { done: string[]; left: string[] }

// ---- GitHub Actions without a fixed version

const SEMVER = /^v?\d+\.\d+\.\d+$/;
/** The commit behind a tag, and the most exact name of that version. Undefined with a reason when that isn't one clear commit. */
export function commitOf(refs: string, ref: string): { sha: string; label: string } | string {
  const all = new Map(refs.split("\n").flatMap((l) => { const m = l.match(/^([a-f\d]{40})\t(refs\/\S+)$/); return m ? [[m[2], m[1]] as const] : []; }));
  // An annotated tag is an object of its own. The line with ^{} is the commit it stands for.
  const at = (tag: string) => all.get(`refs/tags/${tag}^{}`) ?? all.get(`refs/tags/${tag}`), sha = at(ref), branch = all.get(`refs/heads/${ref}`);
  if (!sha || ref.includes("^")) return branch ? "it follows a branch, so which version to stay on is your choice" : "its repository has no version with that name";
  if (branch && branch !== sha) return "it is the name of a version and of a branch, and they differ";
  if (SEMVER.test(ref)) return { sha, label: ref };
  const exact = [...all.keys()].flatMap((r) => { const t = r.match(/^refs\/tags\/([^^]+)$/)?.[1]; return t && SEMVER.test(t) && at(t) === sha ? [t] : []; });
  const near = exact.filter((t) => t.startsWith(`${ref}.`));
  return { sha, label: (near.length ? near : exact).sort((a, b) => compare(b.replace(/^v/, ""), a.replace(/^v/, "")) ?? 0)[0] ?? ref };
}

/** One line of a workflow with the commit in place of the version, and the version as a comment. */
export function pinLine(line: string, u: Pick<Use, "name" | "ref" | "note">, to: { sha: string; label: string }): string {
  const end = line.endsWith("\r") ? "\r" : "", body = end ? line.slice(0, -1) : line, from = `${u.name}@${u.ref}`, i = body.indexOf(from);
  if (i < 0) return line;
  const rest = body.slice(i + from.length), quote = rest.match(/^["']/)?.[0] ?? "", note = u.note.trim().replace(/^v?\d+(?:\.\d+)*\s*/, "");
  return `${body.slice(0, i)}${u.name}@${to.sha}${quote} # ${to.label}${note ? ` ${note}` : ""}${end}`;
}

/** Writes the commit behind every loose version into the workflows of this copy. Only asks git, and runs nothing of the actions. */
export function pinActions(repo: Repo, go: Run): Changed {
  const own = owner(repo.path), done = new Set<string>(), left = new Map<string, string>(), known = new Map<string, string | null>();
  for (const file of workflowFiles(repo)) {
    const body = sourceText(repo, file);
    if (body === undefined) continue;
    const lines = body.split("\n");
    for (const u of parts(body).uses) {
      const what = loose(u, own);
      if (!what) continue;
      const at = u.name.match(/^([\w.-]+\/[\w.-]+)(?:\/[\w./-]+)?$/)?.[1];
      if (!at || !u.ref) { left.set(what, "it isn't a version in a GitHub repository"); continue; }
      // Its check of who built what reads the version from this line, so a commit there breaks it.
      if (/^slsa-framework\/slsa-github-generator\//i.test(u.name)) { left.set(what, "it only works with its version name, by its own design"); continue; }
      if (!known.has(at)) { const r = go("git", ["ls-remote", "--heads", "--tags", `https://github.com/${at}`], repo.path); known.set(at, r.code === 0 ? r.out : null); }
      const refs = known.get(at), to = refs == null ? "its repository could not be read" : commitOf(refs, u.ref);
      if (typeof to === "string") { left.set(what, to); continue; }
      const now = pinLine(lines[u.line - 1], u, to);
      if (now === lines[u.line - 1]) { left.set(what, "its line could not be changed safely"); continue; }
      lines[u.line - 1] = now; done.add(`${what}: ${to.label}, commit ${to.sha.slice(0, 12)}`);
    }
    if (lines.join("\n") !== body) writeFileSync(join(repo.path, file), lines.join("\n"));
  }
  return { done: [...done].sort(), left: [...left].map(([w, why]) => `${w}: ${why}`).sort() };
}

// ---- A waiting time for new package versions

/** The first version that knows the setting. Tried with the real tools: the version before each of Bun's, uv's and Poetry's ignores it, or stops with an error. */
const FROM: Record<Tool, string> = { npm: "11.10.0", pnpm: "10.16.0", yarn: "4.10.0", bun: "1.3.0", uv: "0.9.17", poetry: "2.4.0" };
/** A day is what the check asks for, and it doesn't hold back a fix that Watch itself would take. */
const LINE: Record<Tool, { file: string; table?: string; line: string }> = {
  npm: { file: ".npmrc", line: "min-release-age=1" }, pnpm: { file: "pnpm-workspace.yaml", line: "minimumReleaseAge: 1440" }, yarn: { file: ".yarnrc.yml", line: "npmMinimalAgeGate: 1d" },
  bun: { file: "bunfig.toml", table: "install", line: "minimumReleaseAge = 86400" }, uv: { file: "pyproject.toml", table: "tool.uv", line: 'exclude-newer = "1 day"' }, poetry: { file: "poetry.toml", table: "solver", line: "min-release-age = 1" },
};

/** Adds one line to a settings file, in its table if it has one, and keeps everything else. */
export function addLine(body: string, line: string, table?: string): string {
  const eol = /\r\n/.test(body) ? "\r\n" : "\n", start = !body || body.endsWith("\n") ? body : body + eol;
  if (!table) return `${start}${line}${eol}`;
  const head = new RegExp(`^[ \\t]*\\[[ \\t]*${table.replace(".", "[ \\t]*\\.[ \\t]*")}[ \\t]*\\][ \\t]*(?:#.*)?$`, "m").exec(start.replace(/\r/g, " "));
  if (!head) return `${start}${start ? eol : ""}[${table}]${eol}${line}${eol}`;
  const at = start.indexOf("\n", head.index) + 1;
  return `${start.slice(0, at)}${line}${eol}${start.slice(at)}`;
}

/** The version of Yarn that the project names. The one on this computer can be another. */
const yarnVersion = (dir: string) => { const p = readJson(join(dir, "package.json"))?.packageManager, rc = join(dir, ".yarnrc.yml"); return (typeof p === "string" ? p.match(/^yarn@(\d+\.\d+\.\d+)/)?.[1] : undefined) ?? (existsSync(rc) ? readFileSync(rc, "utf8").match(/^yarnPath:.*yarn-(\d+\.\d+\.\d+)/m)?.[1] : undefined); };

/** Adds the waiting time to the project's own settings, next to each lock file that has none. */
export async function addWaiting(repo: Repo, go: Run, version: Version = installed): Promise<Changed> {
  const done: string[] = [], left: string[] = [];
  for (const { tool, lock } of projectLocks(repo)) {
    const at = dirname(lock), dir = join(repo.path, at), state = await waiting(tool, dir, version), where = `${at === "." ? "" : `${at}/`}`;
    if (!state.gap) continue;
    // A shorter wait, or one that is switched off, was somebody's choice.
    if (!/^no waiting time is set$|has no waiting time of its own/.test(state.gap)) { left.push(`${lock}: ${state.gap}`); continue; }
    // npm and pnpm are judged below, by the same check that found this. An older uv or Yarn stops at a setting it doesn't know.
    const v = tool === "yarn" ? yarnVersion(dir) : tool === "npm" || tool === "pnpm" ? FROM[tool] : await version(tool);
    if ((v ? compare(v, FROM[tool]) ?? -1 : -1) < 0) { left.push(`${lock}: ${v ? `${tool} ${v} is too old` : `the version of ${tool} is unknown`}, and only ${FROM[tool]} or later knows this setting`); continue; }
    const set = tool === "uv" && existsSync(join(dir, "uv.toml")) ? { file: "uv.toml", line: LINE.uv.line } : LINE[tool], path = join(dir, set.file), had = existsSync(path);
    if (had && !lstatSync(path).isFile()) { left.push(`${where}${set.file}: it is a link to another place`); continue; }
    if (tool === "uv" && !had) { left.push(`${lock}: there is no pyproject.toml next to it`); continue; }
    if (go("git", ["check-ignore", "-q", set.file], dir).code === 0) { left.push(`${where}${set.file}: git leaves this file out, so the setting would reach nobody else`); continue; }
    const before = had ? readFileSync(path, "utf8") : "", lockBefore = readFileSync(join(repo.path, lock), "utf8"), undo = () => { if (had) writeFileSync(path, before); else rmSync(path, { force: true }); writeFileSync(join(repo.path, lock), lockBefore); };
    // In uv.toml a key after a table belongs to that table, so there the line goes first.
    writeFileSync(path, set.file === "uv.toml" ? `${set.line}\n${before}` : addLine(before, set.line, "table" in set ? set.table : undefined));
    if (tool === "uv") {
      // uv writes this setting into its lock file. No package may move because of it.
      const r = go("uv", ["lock"], dir), same = (b: string) => parseLock(lock, b).all.map((p) => `${p.name}@${p.version}`).sort().join();
      if (r.code !== 0 || same(readFileSync(join(repo.path, lock), "utf8")) !== same(lockBefore)) { undo(); left.push(`${lock}: ${r.code !== 0 ? "uv could not bring its lock file up to date" : "it would also change package versions"}`); continue; }
    }
    const now = await waiting(tool, dir, version);
    if (now.gap) { undo(); left.push(`${lock}: ${now.gap}`); continue; }
    done.push(`${where}${set.file}: ${set.line}`);
  }
  return { done, left };
}
