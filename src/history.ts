// What Watch found over time, and what is gone since. It stays on this computer, unless you turn on the private log.
import { mkdirSync, rmSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { load, real, type Run } from "./fix.js";
import { VERSION } from "./mcp.js";
import type { Locked } from "./net.js";
import { kindOf, type Kind } from "./page.js";
import { bandOf, type Band } from "./score.js";
import { loadDaily, loadScan, stateDir, type Config } from "./state.js";
import type { Finding } from "./types.js";
import { isObject, quote, readJson, writeJson } from "./util.js";

/** Why a problem is no longer open. "fixed" only when Watch could check: the vulnerable version is gone, or the same check ran again and found nothing. */
export type How = "fixed" | "unclear" | "unwatched";
export interface Problem { /** One finding it came from. Holds paths, so it never leaves this computer. */ id: string; project: string; kind: Kind; level: Band; score: number; what: string; first: string; /** The vulnerable versions, for a package. */ versions?: string[]; /** A person said that it is no problem. It stays out of every number. */ hidden?: true; gone?: string; how?: How; /** Unclear for good: no earlier state of the project shows it. */ asked?: true; /** How often it was fixed and came back. */ back?: number }
/** A pull request that Watch opened, and the problems it is about. */
export interface Pull { url: string; project: string; keys: string[]; alone?: boolean; state?: "MERGED" | "CLOSED"; /** What made the change: a kind of fix, or "hand" when Claude wrote it. */ by?: By; opened?: string; ended?: string; /** The commit it was opened with, and whether another was merged. */ head?: string; edited?: boolean }
export type By = "package" | "pin" | "wait" | "hand";
export interface History { since: string; /** The version of Watch that looked last. */ watch: string; problems: Record<string, Problem>; pulls: Pull[]; /** Where each project was read from last time. */ sources?: Record<string, string>; /** The commit that was read of each GitHub project. Empty when something in it could not be checked. */ commits?: Record<string, string>; /** The last check that was added. */ checked?: { began: string; at: string }; /** What this computer is called in the private log. Made at random. */ code?: string; /** The last try to update the private log. */ sent?: { at: string; ok: boolean; say: string } }

const file = () => join(stateDir(), "history.json");
export function loadHistory(): History | undefined {
  const h = readJson<History>(file());
  return isObject(h) && typeof h.since === "string" && isObject(h.problems) && Array.isArray(h.pulls) ? (h as unknown as History) : undefined;
}
export const saveHistory = (h: History) => writeJson(file(), h);

/** Changes the history with nobody else in between: two sessions can end a check at the same time. */
function change(how: (h: History | undefined) => History): History {
  const lock = `${file()}.lock`;
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  for (let i = 0; ; i++) {
    try { mkdirSync(lock); break; } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST" || i > 300) throw new Error("another check is writing it");
      // It is held for a moment only, so an old one is from a check that was cut off.
      try { if (Date.now() - statSync(lock).mtimeMs > 10_000) rmSync(lock, { recursive: true, force: true }); } catch { /* it was just given back */ }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try { const h = how(loadHistory()); saveHistory(h); return h; } finally { rmSync(lock, { recursive: true, force: true }); }
}

const SITE = /^(?:keys|keys-test|files|scripts|site):(.+)$/, CODE = /^(?:secret|login|route|workflow|database|front|env|cross|html|record):([^:]+):/;
/** The problems in one finding, one for each project. Updates, changes to your setup and things only worth knowing are left out. */
export function problemsOf(f: Finding): [string, Omit<Problem, "first">][] {
  if (!f.rating || !["security", "deadline", "broken", "notice", "affects"].includes(f.outcome) || !["package", "code", "site", "cloud", "computer", "api"].includes(f.check) || /^(?:major|samples|modellist|vendor|scripts-start|keys-open|waiting):/.test(f.id) || (f.check === "api" && f.outcome === "notice")) return [];
  const kind = kindOf(f);
  if (!kind) return [];
  const why = f.rating.why[0] ?? "", base = { id: f.id, kind, level: bandOf(f.rating.score).band, score: f.rating.score }, words = `${why.slice(0, 1).toUpperCase()}${why.slice(1)}`;
  const one = (project: string, name: string, what: string, more: Partial<Problem> = {}): [string, Omit<Problem, "first">] => [`${name}\0${project}`, { ...base, project, what, ...more }];
  // By name, not by version: an update to another vulnerable version fixes nothing.
  const pack = f.id.match(/^(security|deprecated):((npm|PyPI):.+)@([^@]+)$/);
  if (pack) { const name = pack[2].slice(pack[3].length + 1); return (f.scopes ?? []).map((p) => one(p, `${pack[1]}:${pack[2]}`, name, { versions: [pack[4]] })); }
  const site = f.id.match(SITE)?.[1], code = f.id.match(CODE)?.[1];
  // The file is left out, because a key that moved to another file isn't gone.
  if (code) { const name = f.id.startsWith("secret:") ? `secret:${f.id.slice(f.id.lastIndexOf(":") + 1)}` : f.id.replace(`${code}:`, ""); return [one(basename(code), name, words)]; }
  if (site) return [one(site, f.id.slice(0, f.id.indexOf(":")), words)];
  if (f.check === "cloud") return [one(quote(f.item, 80), f.id, quote(f.change.replace(/\. Supabase calls this .*$/, ""), 140))];
  if (f.check === "computer") return [one("This computer", f.id, words)];
  if (f.check === "api") return [...new Set((f.matches ?? []).map((m) => m.repo))].map((p) => one(p, f.id, quote(f.item, 80)));
  return [];
}

/** All problems in a check, with the versions of one package taken together. */
function collect(findings: Finding[], hidden: Set<string>): Map<string, Omit<Problem, "first">> {
  const out = new Map<string, Omit<Problem, "first">>();
  for (const f of findings) for (const [key, p] of problemsOf(f)) {
    const had = out.get(key), now = hidden.has(f.id) || f.left ? { ...p, hidden: true as const } : p;
    if (!had) { out.set(key, now); continue; }
    const top = p.score > had.score ? now : had, versions = [...new Set([...(had.versions ?? []), ...(p.versions ?? [])])].sort();
    // Hidden only when all of it is.
    out.set(key, { ...top, ...(versions.length ? { versions } : {}), hidden: had.hidden && now.hidden });
  }
  return out;
}

export interface Seen { at: string; /** When the check started. */ began?: string; /** Everything the check found, before what you hid was taken out. */ findings: Finding[]; /** What you said is no problem. What is only hidden for some days stays open. */ hidden: Set<string>; cfg: Pick<Config, "repos" | "sites" | "clouds">; repos: { name: string; path: string; locked: Locked[] }[]; /** Where each project was read from. `stuck`: it should have been GitHub. `shared`: versions that were on its main branch once. */ sources?: { path: string; id: string; stuck?: boolean; commits?: Record<string, string>; shared: () => Set<string> }[] }

/** Whether this check could have seen the problem. One that failed says nothing. */
function looked(p: Problem, s: Seen): boolean {
  const failed = s.findings.filter((f) => f.outcome === "unknown"), no = (test: (id: string) => boolean) => !failed.some((f) => test(f.id));
  if (failed.some((f) => f.id.startsWith("unknown:check:") && f.check === finder(p.id))) return false;
  const site = p.id.match(SITE)?.[1];
  if (site) { const kind = p.id.slice(0, p.id.indexOf(":")).replace("-test", ""); return no((id) => id === `unknown:site:${site}` || id === `unknown:${kind}:${site}`); }
  if (p.id.startsWith("cloud:")) { const account = p.id.split(":").slice(0, 3).join(":"); return no((id) => id === `unknown:${account}` || id.startsWith(`unknown:${account}:`)); }
  if (p.id.startsWith("left:")) return no((id) => id.startsWith("unknown:left:"));
  const mine = s.cfg.repos.filter((r) => basename(r) === p.project);
  if (!mine.every((r) => s.repos.some((x) => x.path === r)) || !no((id) => mine.some((r) => id === `unknown:repo:${r}` || id.startsWith(`unknown:${r}:`) || id.startsWith(`unknown:workflow:${r}:`)))) return false;
  if (p.id.startsWith("security:")) return no((id) => id === "unknown:osv" || id === "unknown:osv-part");
  if (p.id.startsWith("deprecated:")) return no((id) => id === "unknown:packages");
  return !p.id.startsWith("model:") || no((id) => id === "unknown:models");
}
const finder = (id: string): Finding["check"] => (SITE.test(id) ? "site" : CODE.test(id) ? "code" : id.startsWith("cloud:") ? "cloud" : id.startsWith("left:") ? "computer" : id.startsWith("model:") ? "api" : "package");

function watched(p: Problem, s: Seen): boolean {
  const site = p.id.match(SITE)?.[1];
  if (site) return s.cfg.sites.some((x) => x === site || x.replace(/^https?:\/\//, "").split("/")[0] === site);
  if (p.id.startsWith("cloud:")) return s.cfg.clouds.some((c) => p.id.startsWith(`cloud:${c.kind}:${c.id}:`));
  return p.id.startsWith("left:") || s.cfg.repos.some((r) => basename(r) === p.project);
}

const inFiles = (p: Pick<Problem, "id">) => !SITE.test(p.id) && !/^(?:cloud|left):/.test(p.id);
/** The projects with an open problem in their files. Only in these can a change on GitHub be a fix. */
export const withOpen = (h: History) => new Set(Object.values(h.problems).filter((p) => !p.gone && inFiles(p)).map((p) => p.project));

type Places = NonNullable<Seen["sources"]>;
/** Where the project of a problem is read from now, when that is another place than last time. Only for problems in its files. */
const moved = (h: History, s: Seen, p: Pick<Problem, "id" | "project">): Places => (!inFiles(p) ? [] : (s.sources ?? []).filter((x) => basename(x.path) === p.project && x.id !== (h.sources?.[x.path] ?? "computer")));
/** GitHub could not be read this time. What this computer has says nothing about what is on it. */
const blind = (h: History, from: Places) => from.some((x) => x.stuck && h.sources?.[x.path]);

/** How a problem that this check didn't find went away. */
function ending(key: string, p: Problem, s: Seen, sameWatch: boolean, from: Places): How {
  if (p.versions) {
    const name = key.slice(key.indexOf(":") + 1, key.indexOf("\0")), still = s.repos.filter((r) => r.name === p.project).flatMap((r) => real(r.locked));
    // The version is still there, so the warning was taken back, or the package counts as private now.
    return p.versions.some((v) => still.includes(`${name}@${v}`) || (from.length && !from.some((x) => x.shared().has(`${name}@${v}`)))) ? "unclear" : "fixed";
  }
  // Read from another place now, so what is gone may never have been there.
  if (from.length) return "unclear";
  // Old chats are deleted by themselves, and a new version of Watch can look for other things.
  return sameWatch && !p.id.startsWith("left:") ? "fixed" : "unclear";
}

/** Adds one check to the history. */
export function add(h: History, s: Seen): History {
  const now = collect(s.findings, s.hidden), problems = { ...h.problems };
  for (const [key, p] of now) {
    const had = problems[key], from = moved(h, s, p);
    if (blind(h, from)) continue;
    // One that came back was never really gone. Seen in another place than last time, it may never have left.
    const back = (had?.back ?? 0) + (had?.gone && had.how === "fixed" && !from.length ? 1 : 0);
    problems[key] = { ...p, first: had?.first ?? s.at, ...(back ? { back } : {}) };
  }
  for (const [key, p] of Object.entries(problems)) {
    const from = moved(h, s, p);
    if (now.has(key) || p.gone || blind(h, from)) continue;
    if (!watched(p, s)) problems[key] = { ...p, gone: s.at, how: "unwatched" };
    else if (looked(p, s)) problems[key] = { ...p, gone: s.at, how: ending(key, p, s, h.watch === VERSION, from) };
  }
  const sources = s.sources && Object.fromEntries(s.sources.map((x) => [x.path, (x.stuck && h.sources?.[x.path]) || x.id]));
  const commits: Record<string, string> = {};
  for (const x of s.sources ?? []) {
    // A problem that could not be looked for may be fixed, so the project is read again soon.
    const open = Object.entries(problems).some(([key, p]) => !p.gone && !now.has(key) && inFiles(p) && p.project === basename(x.path));
    for (const [repo, commit] of Object.entries(x.commits ?? {})) commits[repo] = open || commits[repo] === "" ? "" : commit;
  }
  return { ...h, watch: VERSION, problems, checked: { began: s.began ?? s.at, at: s.at }, ...(sources ? { sources, commits } : {}) };
}

/** The first time, it starts from the last report, so that what was fixed since then counts. */
function begin(at: string): History {
  const last = [loadScan(), loadDaily()].filter((x) => x !== undefined).sort((a, b) => b.at.localeCompare(a.at))[0], since = last?.at ?? at;
  const problems = Object.fromEntries([...collect(last?.findings ?? [], new Set())].map(([k, p]) => [k, { ...p, first: since }]));
  return { since, watch: "", problems, pulls: load().filter((x) => x.pr).map((x) => pullOf(x.pr!, x.project, [x.finding, ...(x.also ?? [])], x.alone)) };
}
/** Called with every full check. One that started before the last one is left out: what it read is older. */
export const record = (s: Seen) => change((had) => { const h = had ?? begin(s.at); return h.checked && s.began && s.began < h.checked.began ? h : add(h, s); });

/** Settles what went away without a clear fix: today's rules look at what the project was at earlier checks. When they find the problem there, and not now, it was really fixed. When they don't, only the rules changed. `look` returns false when that can't be seen now. */
export async function settleUnclear(paths: string[], look: (path: string, see: (found: Finding[]) => boolean) => Promise<boolean>): Promise<void> {
  const unclear = (p: Problem | undefined) => p?.how === "unclear" && !p.asked && !p.versions && (CODE.test(p.id) || p.id.startsWith("model:")), all = Object.entries(loadHistory()?.problems ?? {});
  for (const path of paths) {
    const keys = all.filter(([, p]) => unclear(p) && p.project === basename(path)).map(([k]) => k), there = new Set<string>();
    if (!keys.length || !(await look(path, (found) => { for (const [k] of found.flatMap(problemsOf)) if (keys.includes(k)) there.add(k); return there.size === keys.length; }))) continue;
    change((h) => ({ ...h!, problems: { ...h!.problems, ...Object.fromEntries(keys.filter((k) => unclear(h!.problems[k])).map((k) => [k, { ...h!.problems[k], ...(there.has(k) ? { how: "fixed" as const } : { asked: true as const }) }])) } }));
  }
}

const pullOf = (url: string, project: string, fs: Finding[], alone?: boolean): Pull => ({ url, project: basename(project), keys: [...new Set(fs.flatMap(problemsOf).filter(([, p]) => p.project === basename(project)).map(([k]) => k))], ...(alone ? { alone } : {}) });
/** Called when Watch opened a pull request. */
export function notePull(url: string, project: string, fs: Finding[], alone?: boolean, by?: By, head?: string): void {
  const now = new Date().toISOString();
  change((had) => { const h = had ?? begin(now); return { ...h, pulls: [...h.pulls.filter((x) => x.url !== url), { ...pullOf(url, project, fs, alone), opened: now, ...(by ? { by } : {}), ...(head ? { head } : {}) }] }; });
}
/** Asks GitHub how the open pull requests ended. */
export function settle(h: History, go: Run): History {
  return { ...h, pulls: h.pulls.map((p) => {
    if (p.state || !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(p.url)) return p;
    const r = go("gh", ["pr", "view", p.url, "--json", "state", "--jq", ".state"], stateDir()), state = r.code === 0 ? (r.out.trim().split("\n").pop() ?? "").trim() : "";
    if (state !== "MERGED" && state !== "CLOSED") return p;
    const last = state === "MERGED" && p.head ? go("gh", ["pr", "view", p.url, "--json", "headRefOid", "--jq", ".headRefOid"], stateDir()).out.match(/\b[a-f\d]{40}\b/)?.[0] : undefined;
    return { ...p, state, ended: new Date().toISOString(), ...(last ? { edited: last !== p.head } : {}) };
  }) };
}
/** The same, and saves it with `more`. The questions take a while, so only the answers are put into what is there by then. */
export function saveSettled(h: History, go: Run): (more?: Partial<History>) => History {
  const { pulls } = settle(h, go);
  return (more = {}) => change((now) => ({ ...(now ?? h), pulls: (now ?? h).pulls.map((p) => (p.state ? p : pulls.find((x) => x.url === p.url) ?? p)), ...more }));
}
/** The merged pull request that a fixed problem belongs to. */
export const fixedBy = (h: History, key: string) => (h.problems[key]?.how === "fixed" ? h.pulls.find((p) => p.state === "MERGED" && p.keys.includes(key)) : undefined);

// ---- How well the fixes do

/** What has to be true before a kind of fix counts as proven. evals/README.md says why. */
export const GOAL = { ended: 10, merged: 0.8 };
const NAMES: Record<By, string> = { package: "Vulnerable package, small update", pin: "GitHub Actions without a fixed version", wait: "Waiting time for new packages", hand: "Fixes written by Claude" };
/** Counts for each kind of fix: what became of its pull requests, and whether the problem stayed away. */
export function results(h: History): string {
  const out = ["How Watch's pull requests did. This stays on your computer.", ""];
  for (const by of Object.keys(NAMES) as By[]) {
    const all = h.pulls.filter((p) => p.by === by), merged = all.filter((p) => p.state === "MERGED"), edited = merged.filter((p) => p.edited).length, closed = all.filter((p) => p.state === "CLOSED").length, ended = merged.length + closed;
    if (!all.length) { out.push(`${NAMES[by]}: none yet`); continue; }
    const about = merged.flatMap((p) => p.keys).flatMap((k) => (h.problems[k] ? [h.problems[k]] : [])), back = about.filter((p) => p.back).length, gone = about.filter((p) => p.how === "fixed" && !p.back).length;
    const days = merged.flatMap((p) => (p.opened && p.ended ? [(Date.parse(p.ended) - Date.parse(p.opened)) / 864e5] : [])).sort((a, b) => a - b), share = ended ? (merged.length - edited) / ended : 0;
    out.push(`${NAMES[by]}: ${all.length} opened, ${merged.length} merged${edited ? ` (${edited} after more commits)` : ""}, ${closed} closed without merging, ${all.length - ended} open`);
    if (about.length) out.push(`  After merging: ${gone} of ${about.length} problems confirmed gone, ${back} came back`);
    if (days.length) out.push(`  Half were merged within ${Math.max(1, Math.ceil(days[Math.floor((days.length - 1) / 2)]))} days`);
    if (by !== "hand") out.push(`  ${ended < GOAL.ended ? `Too early to judge: ${ended} of the ${GOAL.ended} finished pull requests it takes` : share >= GOAL.merged && !back ? "Meets the goal" : `Misses the goal: ${Math.round(share * 100)}% merged as Watch wrote them, ${back} came back. Goal: ${GOAL.merged * 100}% and none`}`);
  }
  const old = h.pulls.filter((p) => !p.by).length;
  if (old) out.push("", `${old} from before Watch 0.16.0 are left out, because it didn't note their kind.`);
  return `${out.join("\n")}\n`;
}
