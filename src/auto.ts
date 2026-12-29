// Prepares small package fixes by itself, as one pull request per project. Only in projects where you turned it on. It never merges.
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { applyPackage, check, discard, findChecks, gitIn, goodVersion, has, installScripts, load, nowAt, origin, projects, pullRequest, real, route, run, runChecks, save, Stop, stop, tidy, worse, type Fix, type Route, type Run } from "./fix.js";
import { savePage } from "./page.js";
import { isSample, LOCKS, readRepo } from "./repos.js";
import { loadAutos, loadConfig, loadDaily, loadScan, saveAuto, stateDir, type Auto } from "./state.js";
import type { Finding } from "./types.js";
import { isObject, quote, readJson, tilde } from "./util.js";

/** One finding with at least this score starts a pull request. Smaller ones in the same project come along. */
export const FROM = 60;
const HOURS = 36e5;

export interface Tools { run?: Run; fetch?: typeof fetch; say?: (s: string) => void; now?: () => number }

/** The small package fixes of one project, worst first. */
export function candidates(project: string, findings: Finding[], repos: string[]): Finding[] {
  // Two watched folders with one name can't be told apart in a finding, so neither is touched.
  if (repos.filter((r) => basename(r) === basename(project)).length > 1) return [];
  const byHand = new Set(load().filter((x) => x.project === project && !x.alone).map((x) => route(x.finding).name));
  return findings.filter((f) => f.outcome === "security" && f.advisory && f.confidence !== "low" && route(f).kind === "package" && projects(f, repos).includes(project) && !byHand.has(route(f).name)).sort((a, b) => (b.rating?.score ?? 0) - (a.rating?.score ?? 0));
}

/** Important ones that a person has to do, so that the pull request can name them. */
const forPerson = (project: string, findings: Finding[], repos: string[]) => findings.filter((f) => f.outcome === "security" && f.advisory && (f.rating?.score ?? 0) >= FROM && route(f).kind !== "package" && projects(f, repos).includes(project)).map((f) => `${quote(f.item, 80)}: ${route(f).why}`);

/** next and eslint-config-next, for example, are released together and expect the same version. */
const FAMILY: Record<string, RegExp> = { next: /^(?:eslint-config-next|@next\/[\w-]+)$/ };
function relatives(root: string, files: string[], r: Route): Route[] {
  const want = r.ecosystem === "npm" ? FAMILY[r.name!] : undefined;
  if (!want) return [];
  const names = new Set<string>();
  for (const f of files.filter((x) => basename(x) === "package.json" && !isSample(x))) { const j = readJson(join(root, f)); for (const k of ["dependencies", "devDependencies"]) if (isObject(j?.[k])) for (const n of Object.keys(j[k])) if (want.test(n)) names.add(n); }
  return [...names].map((name) => ({ ...r, name }));
}

/** An open pull request that already changes one of these files. Titles don't help: "Update Next.js" is about the package next. */
function busy(github: string, project: string, files: string[], go: Run): string | undefined {
  const r = go("gh", ["pr", "list", "--repo", github, "--state", "open", "--json", "url,files", "--limit", "50"], project);
  let list: unknown;
  try { list = r.code === 0 ? JSON.parse(r.out) : undefined; } catch { /* below */ }
  if (!Array.isArray(list)) return stop("Could not ask GitHub which pull requests are open.");
  return list.filter(isObject).find((p) => Array.isArray(p.files) && p.files.some((x) => isObject(x) && files.includes(String(x.path))))?.url as string | undefined;
}

/** Why Watch can't open pull requests in this project, or null. Asks git only, not GitHub. */
export function unfit(project: string, go: Run = run): string | null {
  const g = gitIn(go, project);
  if (!g.maybe("rev-parse", "--show-toplevel")) return "it is not in git. If the repository is a folder inside it, watch that folder too";
  return /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)/.test(g.maybe("remote", "get-url", "origin") ?? "") ? null : "it has no origin on github.com";
}

/** One project. Returns what to remember. */
async function one(project: string, fs: Finding[], byHand: string[], go: Run, get: typeof fetch, say: (s: string) => void, now: number): Promise<Auto> {
  const at = new Date(now).toISOString(), tried = fs.map((f) => f.id), later = (why: string): Auto => ({ at, state: "later", say: why, tried: [] });
  let fix: Pick<Fix, "name" | "project" | "dir" | "branch"> | undefined;
  try {
    const place = origin(project, `packages-${at.slice(0, 10)}`, go, () => {});
    if (!place.github) return { at, state: "failed", say: "It has no origin on github.com, so there is nowhere to open a pull request.", tried };
    // Asked before the long part: without gh, all the work would end in nothing.
    if (go("gh", ["repo", "view", place.github, "--json", "visibility"], project).code !== 0) return later("GitHub's gh tool isn't installed, isn't signed in, or can't see the project.");

    const good: Finding[] = [], left = [...byHand];
    for (const f of fs) { const g = await goodVersion(f, get, 1); if (route(g.finding).kind === "package" && g.finding.available) good.push(g.finding); else left.push(`${quote(f.item, 80)}: ${g.why ?? "no small update fixes it"}`); }
    if (!good.some((f) => (f.rating?.score ?? 0) >= FROM)) return later(`Nothing important can be updated yet. ${left.slice(0, 3).join(" ")}`);

    fix = { name: place.name, project, dir: place.dir, branch: place.branch };
    // Written down first, so that the next run can clean up if this one is cut off.
    saveAuto(project, { at, state: "running", say: "Being prepared.", tried: loadAutos()[project]?.tried ?? [], name: place.name, branch: place.branch });
    place.make();
    const root = join(place.dir, place.prefix), g = gitIn(go, place.dir), repo = readRepo(root);
    if (repo.problems.length) stop(`Could not read: ${repo.problems.join(", ")}`);
    const there = (ps = real(repo.locked)) => good.filter((f) => { const r = route(f); return ps.includes(`${r.ecosystem}:${r.name}@${r.from}`); }), open = there();
    if (!open.some((f) => (f.rating?.score ?? 0) >= FROM)) { discard(fix, go); return { at, state: "failed", say: `The newest ${place.baseBranch} doesn't have these problems any more. Your folder may be behind it.`, tried }; }

    const near = repo.files.filter((x) => open.some((f) => { const r = route(f); return (LOCKS.has(basename(x)) && !isSample(x) && has(root, x, r)) || (r.ecosystem === "PyPI" && /(^|\/)requirements[\w.-]*\.txt$/.test(x)); })), found = findChecks(root, repo.files, near), other = busy(place.github, project, near.map((x) => (place.prefix ? `${place.prefix}/${x}` : x)), go);
    if (other) { discard(fix, go); return later(`An open pull request changes the same package files: ${other}. Watch waits until it is merged or closed.`); }
    const full: Fix = { name: place.name, finding: open[0], project, dir: place.dir, prefix: place.prefix, branch: place.branch, base: place.base, baseBranch: place.baseBranch, github: place.github, auto: true, alone: true, installs: found.installs, checks: found.checks, skipped: found.skipped, before: {}, locked: real(repo.locked), scripts: installScripts(root, repo.files), started: at };
    full.before = runChecks(full, "before", go, () => {});
    tidy(full, go);

    const done: Finding[] = [];
    for (const f of open) {
      const r = route(f), still = () => real(readRepo(root).locked).includes(`${r.ecosystem}:${r.name}@${r.from}`);
      // Another update may have taken this one along.
      const why = still() ? applyPackage(root, repo.files, r, go) : null;
      if (why) { left.push(`${quote(f.item, 80)}: ${why.split("\n")[0]}`); tidy(full, go); continue; }
      g.must("add", "-A");
      for (const x of relatives(root, repo.files, r)) { if (applyPackage(root, repo.files, x, go)) tidy(full, go); else g.must("add", "-A"); }
      done.push({ ...f, available: nowAt(root, r) });
    }
    if (!done.some((f) => (f.rating?.score ?? 0) >= FROM)) { discard(fix, go); return { at, state: "failed", say: `None of the important ones could be updated alone. ${left.slice(0, 3).join(" ")}`, tried }; }
    full.finding = done[0]; full.also = done.slice(1); full.now = done[0].available;
    save(full);
    await check(full, go, get, () => {});
    const bad = worse(full.before, full.tested!.after);
    if (bad.length) { discard(fix, go); return { at, state: "failed", say: `Worked before the updates and doesn't after: ${bad.join(", ")}. No pull request was opened. Try them one by one with /maxme-watch:fix.`, tried }; }
    pullRequest(full, undefined, left.length ? `Left out, because they need a person:\n\n${left.slice(0, 20).map((l) => `- ${quote(l, 240)}`).join("\n")}` : undefined, go, () => {});
    say(`${quote(basename(project), 80)}: ${full.pr}`);
    return { at, state: "opened", say: `Updates ${done.length} package${done.length > 1 ? "s" : ""}${left.length ? `, ${left.length} left out` : ""}. You merge it.`, tried, pr: full.pr, name: place.name, branch: place.branch };
  } catch (e) {
    if (fix) try { discard(fix, go); } catch { /* the next run tries again */ }
    return later(e instanceof Stop ? quote(e.message, 300) : `It stopped with an error: ${quote((e as Error).message, 200)}`);
  }
}

/** One run at a time. A run that died leaves its lock behind, so an old one doesn't count. */
function lock(now: number): (() => void) | null {
  const at = join(stateDir(), "auto.lock"), free = () => rmSync(at, { force: true });
  try { if (now - statSync(at).mtimeMs < 3 * HOURS && alive(readJson(at))) return null; free(); } catch { /* none, or unreadable */ free(); }
  try { mkdirSync(stateDir(), { recursive: true, mode: 0o700 }); writeFileSync(at, JSON.stringify({ pid: process.pid }), { flag: "wx", mode: 0o600 }); return free; } catch { return null; }
}
const alive = (x: unknown) => { if (!isObject(x) || typeof x.pid !== "number") return false; try { process.kill(x.pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; } };

/** Goes through the projects where you turned this on. Returns how many pull requests it opened. */
export async function autoFix(tools: Tools = {}): Promise<number> {
  const cfg = loadConfig(), on = (cfg.auto ?? []).filter((p) => cfg.repos.includes(p)), go = tools.run ?? run, get = tools.fetch ?? fetch, say = tools.say ?? (() => {}), now = (tools.now ?? Date.now)();
  if (!on.length) return 0;
  const free = lock(now);
  if (!free) { say("Another run is busy with this."); return 0; }
  let opened = 0;
  try {
    const day = loadDaily(), last = loadScan(), s = day && (!last || day.at > last.at) ? day : last;
    if (!s || now - Date.parse(s.at) > 24 * HOURS) { say("The last check is over a day old. Run a check first."); return 0; }
    const gap = s.findings.some((f) => f.id === "unknown:osv");
    for (const project of on) {
      const was = loadAutos()[project], name = quote(basename(project), 80);
      if (was?.state === "running" && was.name && was.branch) discard({ name: was.name, project, dir: join(stateDir(), "fixes", was.name), branch: was.branch }, go);
      if (was?.state === "opened" && was.pr) {
        const r = go("gh", ["pr", "view", was.pr, "--json", "state", "--jq", ".state"], project), state = r.code === 0 ? (r.out.trim().split("\n").pop() ?? "").trim() : ""; // gh can print a hint first
        if (state !== "MERGED" && state !== "CLOSED") { say(`${name}: ${state === "OPEN" ? "the last pull request is still open" : "could not ask GitHub about the last pull request"}: ${was.pr}`); continue; }
        if (was.name && was.branch) discard({ name: was.name, project, dir: join(stateDir(), "fixes", was.name), branch: was.branch }, go);
      }
      if (was?.state === "later" && now - Date.parse(was.at) < 12 * HOURS) { say(`${name}: not now. ${was.say}`); continue; }
      const fs = candidates(project, s.findings, cfg.repos);
      if (!fs.some((f) => (f.rating?.score ?? 0) >= FROM && !was?.tried.includes(f.id))) { say(`${name}: ${gap ? "vulnerabilities could not be looked up in the last check, so nothing is known to fix. Check again." : "nothing new to fix."}`); continue; }
      const r = await one(project, fs, forPerson(project, s.findings, cfg.repos), go, get, say, now);
      saveAuto(project, { ...r, tried: [...new Set([...(was?.tried ?? []).filter((id) => s.findings.some((f) => f.id === id)), ...r.tried])] });
      if (r.state === "opened") opened++; else say(`${name}: ${r.say}`);
    }
    // The page was written before this, so it doesn't name the new pull requests yet.
    if (last) try { savePage(last); } catch { /* the next check writes it */ }
  } finally { free(); }
  return opened;
}

/** The commands: fix auto on, off, run, or nothing for a list. */
export async function auto(args: string[], folder: (p: string) => string, change: (list: string[]) => void, tools: Tools = {}): Promise<number> {
  const [what, at] = args, cfg = loadConfig(), list = cfg.auto ?? [], say = tools.say ?? ((x: string) => console.log(x));
  if (what === "run") { await autoFix({ ...tools, say }); return 0; }
  if (what === "on" || what === "off") {
    if (!at) { console.error(`Which project? fix auto ${what} <folder>`); return 2; }
    const p = folder(at);
    if (what === "off") { change(list.filter((x) => x !== p)); say(`Automatic pull requests are off for ${tilde(p)}. One that is open stays open.`); return 0; }
    if (!cfg.repos.includes(p)) { console.error(`Not a watched project: ${tilde(p)}. Add it first: add <folder>`); return 2; }
    const why = unfit(p, tools.run);
    if (why) { console.error(`Not turned on for ${tilde(p)}: ${why}.`); return 2; }
    change([...new Set([...list, p])]);
    say(`Automatic pull requests are on for ${tilde(p)}. After a check, Watch may install and test small package updates on this computer, and open a pull request. You merge.`);
    return 0;
  }
  if (what) { console.error("Use: fix auto, fix auto on <folder>, fix auto off <folder>, or fix auto run"); return 2; }
  const known = loadAutos();
  say(list.length ? list.map((p) => `${tilde(p)}: ${known[p] ? `${known[p].say}${known[p].pr ? ` ${known[p].pr}` : ""}` : "on, nothing done yet"}`).join("\n") : "Automatic pull requests are off everywhere. Turn them on for one project: /maxme-watch:approve auto");
  return 0;
}
