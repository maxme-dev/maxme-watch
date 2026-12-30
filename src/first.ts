// The first time: which projects to suggest, when to offer the first check, and a short first result.
import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, isAbsolute, join, sep } from "node:path";
import { noStart, route } from "./fix.js";
import { pagePath, who } from "./page.js";
import { bandOf } from "./score.js";
import { claudeDir, claudeJson, loadConfig, stateDir, type Scan } from "./state.js";
import type { Finding } from "./types.js";
import { isObject, quote, readJson, tilde, writeJson } from "./util.js";

const real = (p: string) => { try { return realpathSync(p); } catch { return undefined; } };
const under = (p: string, dir: string) => p === dir || p.startsWith(dir.endsWith(sep) ? dir : dir + sep);
const SIGNS = ["package.json", "pyproject.toml", "requirements.txt", "deno.json", "Cargo.toml", "go.mod", "Gemfile", "composer.json", "index.html"];

/** The project a folder belongs to: the git folder around it, or itself when it looks like a project. Never the home folder or one around it. */
function projectOf(folder: string): string | undefined {
  const home = real(homedir()) ?? homedir();
  for (let d = folder; !under(home, d) && dirname(d) !== d; d = dirname(d)) if (existsSync(join(d, ".git"))) {
    // A file instead of a folder is a second working copy of a project that is somewhere else.
    try { return statSync(join(d, ".git")).isDirectory() ? d : undefined; } catch { return undefined; }
  }
  return !under(home, folder) && SIGNS.some((s) => existsSync(join(folder, s))) ? folder : undefined;
}

/** Projects right inside a folder that isn't one itself, the last changed first. It looks one level down and no further. */
function inside(folder: string): string[] {
  if (projectOf(folder) || under(real(homedir()) ?? homedir(), folder)) return [];
  const changed = (p: string) => Math.max(...["index", "HEAD"].map((n) => { try { return statSync(join(p, ".git", n)).mtimeMs; } catch { return 0; } }));
  try {
    return readdirSync(folder, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => join(folder, e.name))
      .filter((p) => existsSync(join(p, ".git")) && projectOf(p) === p).map((p) => [p, changed(p)] as const).sort((a, b) => b[1] - a[1]).map(([p]) => p);
  } catch { return []; }
}
const FEW = 3; // A folder with more projects than this is where someone keeps them all, so using it says nothing about which one.

/** When Claude Code last saved a chat in a folder. 0 when that isn't known. */
function lastChat(folder: string): number {
  const dir = join(claudeDir(), "projects", folder.replace(/[^A-Za-z0-9]/g, "-"));
  try { return Math.max(0, ...readdirSync(dir).filter((n) => n.endsWith(".jsonl")).map((n) => statSync(join(dir, n)).mtimeMs)); } catch { return 0; }
}

export interface Suggested { folders: string[]; here?: string; /** Claude Code's own list could not be read, so only this folder is known. */ blind: boolean; /** Used folders that hold too many projects to guess from. */ crowded: number }
/** Projects that Claude Code was used in, newest first. It reads Claude Code's own list and looks nowhere else. */
export function suggest(cwd: string, most = 4): Suggested {
  const cfg = loadConfig(), home = real(homedir()) ?? homedir(), temp = ["/tmp", tmpdir(), claudeDir(), stateDir()].flatMap((d) => [d, real(d) ?? d]).filter((d) => !under(home, d));
  const fits = (p: string) => !temp.some((d) => under(p, d)) && !cfg.repos.some((r) => under(p, r)) && !cfg.exclude.some((x) => under(p, x)) && quote(p, 1000) === p;
  let known: string[] = [], blind = false;
  // Claude Code doesn't promise to keep this file as it is.
  try { const all = readJson(claudeJson())?.projects; if (isObject(all)) known = Object.keys(all); else blind = true; } catch { blind = true; }
  const when = new Map<string, number>(), crowds = new Set<string>();
  for (const k of known) {
    const at = isAbsolute(k) ? real(k) : undefined;
    if (!at || temp.some((d) => under(at, d))) continue;
    const own = projectOf(at), all = (own ? [own] : inside(at)).filter(fits);
    if (all.length > FEW) crowds.add(at); else for (const p of all) when.set(p, Math.max(when.get(p) ?? 0, lastChat(k)));
  }
  const now = real(cwd), mine = now && projectOf(now), held = now && !mine && !temp.some((d) => under(now, d)) ? inside(now).filter(fits) : [];
  const here = mine && fits(mine) ? mine : held.length === 1 ? held[0] : undefined, first = here ? [here] : held.length <= FEW ? held : [];
  for (const p of first) when.delete(p);
  return { folders: [...first, ...[...when].sort((a, b) => b[1] - a[1]).map(([p]) => p)].slice(0, most), here, blind, crowded: crowds.size };
}

export function suggestText(s: Suggested): string {
  const more = s.crowded ? [`Claude Code was also used in ${s.crowded} folder${s.crowded > 1 ? "s that each hold" : " that holds"} many projects, so the list may be incomplete. Tell the user they can type another folder.`] : [];
  if (!s.folders.length) return ["No projects to suggest. Ask the user for a folder.", ...more].join("\n");
  return [`Projects to suggest, the current one first, then the most recently used:`, ...s.folders.map((f) => `- ${tilde(f)}${f === s.here ? " (current project)" : ""}`), ...(s.blind ? ["Claude Code's own list of projects could not be read, so there may be more. The user can name them."] : []), ...more].join("\n");
}

const OFFERS = 3, note = () => join(stateDir(), "first.json");
/** For Claude, before the first check: offer it. After three sessions it stays quiet. */
export function offer(): string | null {
  let made = 0;
  try { const n = readJson(note())?.offers; made = typeof n === "number" ? n : 0; } catch { /* start again */ }
  if (made >= OFFERS) return null;
  writeJson(note(), { offers: made + 1 });
  return `The user installed the MaxWatch plugin and it has not run its first check yet. In your first reply, do what the user asked first. Then end with one short offer, in the user's language: MaxWatch is installed, and you can run its first check now. It only looks and changes nothing, and the makers of MaxWatch receive nothing. If they say yes, use the maxwatch:check skill. Don't start it without a yes, and don't offer it again in this conversation.`;
}

/** What could not be checked, in words that never read as good news. */
const gaps = (s: Scan) => s.findings.filter((f) => f.outcome === "unknown");
const kind = (f: Finding) => (f.advisory || f.id.startsWith("security:") ? "package" : /^(?:secret|env|front):/.test(f.id) ? "key" : f.id.split(":")[0]);
const place = (f: Finding) => f.id.match(/^(?:secret|env|front|login|route|workflow|database|cross|html|record):([^:]+):/)?.[1] ?? f.scopes?.[0] ?? "";

/** A possible key in a test. Most are made up, so it stays in the report but never leads a first result. */
const guess = (f: Finding) => f.id.startsWith("secret:") && f.confidence === "low" && f.matches?.[0]?.kind === "test";

/** The same reason is said once, for however many things it stopped. */
function gapLines(open: Finding[]): string {
  const by = new Map<string, Finding[]>();
  for (const f of open) by.set(f.change, [...(by.get(f.change) ?? []), f]);
  const all = [...by].map(([why, fs]) => { const names = [...new Set(fs.map((f) => quote(f.item, 80)))]; return `${names.slice(0, 2).join(", ")}${names.length > 2 ? ` and ${names.length - 2} more` : ""}: ${quote(why, 160)}`; });
  return `${all.slice(0, 5).join("; ")}${all.length > 5 ? "; and more below" : ""}`;
}

/** At most three problems, one of each kind in a project, so that one cause doesn't fill the list. */
export function firstFew(s: Scan): { f: Finding; n: number; more: number[] }[] {
  const out = new Map<string, { f: Finding; n: number; more: number[] }>();
  const rated = s.findings.map((f, i) => ({ f, n: i + 1 })).filter(({ f }) => f.rating && !["unknown", "ignore"].includes(f.outcome) && !guess(f) && bandOf(f.rating.score).band !== "low");
  for (const { f, n } of rated.sort((a, b) => b.f.rating!.score - a.f.rating!.score || a.n - b.n)) {
    const key = `${kind(f)}|${place(f)}`, had = out.get(key);
    if (had) had.more.push(n); else out.set(key, { f, n, more: [] });
  }
  return [...out.values()].slice(0, 3);
}

export function firstResult(s: Scan, watched = loadConfig().repos.length): string[] {
  const few = firstFew(s), open = gaps(s), out = ["## First result", ""];
  if (!watched) out.push("No project is watched yet, so this covers only the Claude setup and command-line tools.", "");
  if (few.length) for (const [i, x] of few.entries()) out.push(`${i + 1}. Finding ${x.n}, ${bandOf(x.f.rating!.score).title}: ${quote(x.f.item, 140)}: ${quote(x.f.change, 300)}${x.more.length ? ` (same kind here: finding${x.more.length > 1 ? "s" : ""} ${x.more.join(", ")})` : ""}`);
  else out.push(open.length ? "Nothing urgent in what could be checked. Some things could not be checked, so this doesn't mean all is well." : `Nothing urgent found${watched ? "" : " there"}.`);
  // A fix is offered only for a problem that matters, and only when Watch can make the whole change itself.
  const small = s.findings.map((f, i) => ({ f, n: i + 1 })).filter(({ f }) => f.rating && bandOf(f.rating.score).band !== "low" && ["package", "change"].includes(route(f).kind)).sort((a, b) => b.f.rating!.score - a.f.rating!.score || a.n - b.n), fix = small.find(({ f }) => who(f) === "watch"), stuck = fix ? undefined : small.find(({ f }) => noStart(f));
  if (fix) out.push("", `First fix to offer: finding ${fix.n}, ${quote(fix.f.item, 140)}. The user types: /maxwatch:fix ${fix.n}`);
  if (stuck) out.push("", `No fix to offer for finding ${stuck.n}: ${noStart(stuck.f)}.`);
  const updates = s.findings.filter((f) => f.outcome === "update").length, shown = new Set(few.flatMap((x) => [x.n, ...x.more])), rest = s.findings.filter((f, i) => !["update", "unknown", "ignore"].includes(f.outcome) && !shown.has(i + 1)).length;
  if (updates || rest) out.push("", [updates ? `Ordinary updates: ${updates}.` : "", rest ? `Other findings: ${rest}.` : ""].filter(Boolean).join(" "));
  if (open.length) out.push("", `Could not be checked: ${open.length}. ${gapLines(open)}`);
  if (existsSync(pagePath())) out.push("", `The whole report as a page: ${tilde(pagePath())}`);
  return [...out, ""];
}
