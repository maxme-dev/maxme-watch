import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { basename } from "node:path";
import { tally } from "./behaviour.js";
import { checkModels, checkVendors, retirements, type Retirement } from "./api.js";
import { checkClis } from "./clis.js";
import { checkClouds } from "./cloud.js";
import { checkComputer } from "./computer.js";
import { checkCooldown } from "./cooldown.js";
import { checkLogins, checkSecrets } from "./code.js";
import { checkDatabases } from "./database.js";
import { checkExposed } from "./exposed.js";
import { loadHistory, record, settleUnclear } from "./history.js";
import { copyDir, dropCopies, earlierStates } from "./github.js";
import { inventory } from "./inventory.js";
import { toolSnapshots } from "./remote.js";
import { checkPackages } from "./packages.js";
import { checkScripts, readPages } from "./pages.js";
import { readRepo, type Repo } from "./repos.js";
import { savePage } from "./page.js";
import { checkEnv, checkRisky } from "./risky.js";
import { checkRoutes } from "./routes.js";
import { checkKeys } from "./sitekeys.js";
import { isOpen, rate } from "./score.js";
import { checkSites } from "./sites.js";
import { findSources, onceShared, onlyHere, type Source } from "./sources.js";
import { adopt, startingPoint } from "./startup.js";
import { byList, leftOf, notePlaces } from "./leftout.js";
import { isHidden, loadBaseline, loadConfig, loadDecisions, saveBaseline, saveScan, type Config, type Scan } from "./state.js";
import { changedSince, checkMcp, checkPlugins, checkSkills, snapshot, type Snapshot } from "./tooling.js";
import type { BaselineEntry, Finding, Outcome } from "./types.js";
import { quote, tilde, today } from "./util.js";
import { checkWorkflows } from "./workflows.js";

const ORDER: Outcome[] = ["security", "changed", "deadline", "affects", "broken", "update", "notice", "wait", "unknown", "ignore"];

export const toBaseline = (s: Snapshot, by: BaselineEntry["approved_by"]): BaselineEntry => ({ hash: s.hash, label: s.label, version: s.version, powers: s.powers, files: s.files, ...(s.does ? { does: tally(s.does()) } : {}), approved_at: new Date().toISOString(), approved_by: by });

const serious = (f: Finding) => Boolean(f.new_behaviour?.some((d) => d.strong));
export function sortFindings(fs: Finding[]): Finding[] {
  return [...fs].sort((a, b) => ORDER.indexOf(a.outcome) - ORDER.indexOf(b.outcome) || (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || (b.rating?.score ?? 0) - (a.rating?.score ?? 0) || Number(serious(b)) - Number(serious(a)) || Number(Boolean(b.new_powers?.length)) - Number(Boolean(a.new_powers?.length)) || a.item.localeCompare(b.item));
}

const hostOf = (site: string) => { try { return new URL(site.includes("://") ? site : `https://${site}`).hostname; } catch { return site; } };
const originOf = (path: string) => { try { return execFileSync("git", ["-c", "core.fsmonitor=false", "-C", path, "remote", "get-url", "origin"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return undefined; } };

/** Keeps one check's crash from hiding the others. */
async function guarded(name: string, check: Finding["check"], job: () => Promise<Finding[]>): Promise<Finding[]> {
  try { return await job(); } catch (e) { return [{ id: `unknown:check:${name}`, check, item: name, change: `Not checked: this check stopped with an error (${(e as Error).message.slice(0, 120)})`, outcome: "unknown", action: "review", checked_at: today() }]; }
}

/** The findings in the files of one project as it was at earlier checks, with the rules of now. */
export async function lookBack(from: Source, models: Retirement[], see: (found: Finding[]) => boolean): Promise<boolean> {
  for (const repo of from.uses) {
    const now = copyDir(repo), ok = await earlierStates(repo, (dir) => {
      const was = [readRepo(from.path, from.parts.map((p) => (p.dir === now || p.dir?.startsWith(`${now}/`) ? { ...p, dir: `${dir}${p.dir.slice(now.length)}` } : p)))];
      return see([...checkModels(was, models), ...checkSecrets(was), ...checkLogins(was), ...checkRoutes(was), ...checkDatabases(was), ...checkRisky(was), ...checkWorkflows(was)].map((f) => ({ ...f, rating: rate(f, { sites: [], open: new Map() }) })));
    });
    if (!ok) return false;
  }
  return true;
}

export async function scan(cfg: Config = loadConfig(), save = true, find = findSources): Promise<Scan> {
  const began = new Date().toISOString(), notes: string[] = [], findings: Finding[] = [];
  let models: Retirement[] | undefined;
  const present = cfg.repos.filter((r) => existsSync(r));
  for (const r of cfg.repos.filter((x) => !present.includes(x))) findings.push({ id: `unknown:repo:${r}`, check: "package", item: tilde(r), change: "Not checked: the folder is missing", outcome: "unknown", action: "review", checked_at: today(), next: `Stop watching it with: watch remove ${tilde(r)}` });

  const inv = inventory(present), now = snapshot(inv), was = loadBaseline(), firstRun = !was;
  const start = Object.fromEntries(now.items.map((s) => [s.key, toBaseline(s, "first run")])), more = adopt(was ?? start, now.items), base = more ?? was!;
  if (more && (was || save)) saveBaseline(more);
  // Entries from before 0.9.0 have no record of what the scripts do. Nothing changed in these, so it can be added.
  const old = was ? now.items.filter((s) => s.does && base[s.key]?.hash === s.hash && !base[s.key].does) : [];
  if (old.length && save) { for (const s of old) base[s.key].does = tally(s.does!()); saveBaseline(base); }
  if (was) findings.push(...changedSince(base, now.items));
  findings.push(...startingPoint(present, base, now.items));
  for (const p of [...inv.problems, ...now.problems]) findings.push({ id: `unknown:read:${p}`, check: "tooling", item: "your Claude setup", change: `Not checked: ${p}`, outcome: "unknown", action: "review", checked_at: today() });

  const repos: Repo[] = [], mine: Repo[] = [], sources = await find(present);
  for (const r of present) {
    try { const from = sources.find((x) => x.path === r)!, repo = readRepo(r, from.parts), extra = onlyHere(from); repos.push(repo); if (extra) mine.push(extra); if (from.stuck) findings.push({ id: `unknown:source:${r}`, check: "package", item: repo.name, change: `Not checked on GitHub: read from ${from.say}`, outcome: "unknown", action: "review", checked_at: today(), next: "What this computer has can be older or newer than GitHub, so nothing here counts as fixed this time." }); for (const p of repo.problems) findings.push({ id: `unknown:${r}:${p}`, check: "package", item: repo.name, change: `Not checked: ${p}`, outcome: "unknown", action: "review", checked_at: today() }); }
    catch { findings.push({ id: `unknown:repo:${r}`, check: "package", item: tilde(r), change: "Not checked: the folder could not be read", outcome: "unknown", action: "review", checked_at: today() }); }
  }

  const parts = await Promise.all([
    guarded("plugins", "tooling", () => checkPlugins(inv, cfg)),
    guarded("MCP servers", "tooling", () => checkMcp(inv, cfg)),
    guarded("skills", "tooling", async () => checkSkills(inv)),
    guarded("AI models", "api", async () => {
      if (!repos.length) return [];
      const list = await retirements();
      if (list.ok) models = list.value;
      return list.ok ? checkModels(repos, list.value) : [{ id: "unknown:models", check: "api", item: "retired AI models", change: `Not checked: ${list.error}`, outcome: "unknown", action: "review", checked_at: today() }];
    }),
    guarded("vendor changelogs", "api", async () => { const r = await checkVendors(repos, cfg.vendors); if (r.checked.length) notes.push(`Vendor changelogs read: ${r.checked.join(", ")}. Other APIs you use are not covered; add one with: vendor add.`); return r.findings; }),
    guarded("command-line tools", "tooling", async () => { const r = await checkClis(cfg); if (r.checked.length) notes.push(`Command-line tools checked: ${r.checked.join(", ")}.`); return r.findings; }),
    guarded("remote MCP servers", "tooling", async () => {
      const r = await toolSnapshots(inv), known = loadBaseline() ?? {}, fresh = r.items.filter((s) => !known[s.key]);
      if (fresh.length && save) { saveBaseline({ ...known, ...Object.fromEntries(fresh.map((s) => [s.key, toBaseline(s, "first run")])) }); if (!firstRun) notes.push(`${fresh.length} remote MCP server${fresh.length > 1 ? "s'" : "'s"} tools were recorded as the starting point.`); }
      if (r.signin.length) notes.push(`These MCP servers need a sign-in, so changes to their tools can't be seen: ${r.signin.map((x) => quote(x, 60)).join(", ")}.`);
      return [...changedSince(known, r.items.filter((s) => known[s.key])), ...r.findings];
    }),
    guarded("packages", "package", async () => { const r = await checkPackages(repos, cfg); notes.push(...r.notes); return r.findings; }),
    guarded("keys and passwords in code", "code", async () => checkSecrets([...repos, ...mine])),
    guarded("keys left on this computer", "computer", () => checkComputer()),
    guarded("login cookies", "code", async () => checkLogins(repos)),
    guarded("API addresses", "code", async () => checkRoutes(repos)),
    guarded("database rules", "code", async () => checkDatabases(repos)),
    guarded("risky settings and code", "code", async () => [...checkRisky(repos), ...mine.flatMap(checkEnv)]),
    guarded("GitHub Actions", "code", async () => checkWorkflows(repos)),
    guarded("waiting time for new packages", "package", () => checkCooldown(repos)),
    guarded("websites", "site", () => checkSites(cfg.sites, fetch, async (home) => { const pages = await readPages(home); return [...(await checkScripts(home, fetch, pages)), ...(await checkKeys(home, pages)), ...(await checkExposed(home))]; })),
    guarded("cloud accounts", "cloud", () => checkClouds(cfg.clouds)),
  ]);
  findings.push(...parts.flat());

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

  const decisions = loadDecisions(), seen = new Set<string>(), once = findings.filter((f) => !seen.has(f.id) && seen.add(f.id));
  const listed = byList(once, repos), unique = listed.findings;
  notePlaces(unique, [...repos, ...mine]);
  notes.push(...listed.notes);
  const shown = unique.filter((f) => f.outcome !== "ignore" && !f.left && !isHidden(f, decisions));
  const open = new Map<string, boolean>();
  await Promise.all(repos.filter((r) => shown.some((f) => f.outcome === "security" && f.id.startsWith(`secret:${r.path}:`))).map(async (r) => { const x = await isOpen(originOf(r.path)); if (x !== undefined) open.set(r.path, x); }));
  for (const f of shown) f.rating = rate(f, { sites: cfg.sites.map(hostOf), open });
  if (cfg.log && loadHistory()?.sent?.ok === false) notes.push(`${quote(loadHistory()!.sent!.say, 300)} (${loadHistory()!.sent!.at.slice(0, 10)})`);
  const hidden = unique.filter((f) => f.outcome !== "ignore" && !shown.includes(f)), said = hidden.filter((f) => !f.left && decisions[f.id]?.action === "ignore");
  const at = new Date().toISOString();
  try {
    record({ at, began, findings: [...shown, ...hidden.map((f) => ({ ...f, rating: rate(f, { sites: cfg.sites.map(hostOf), open }) }))], hidden: new Set(said.map((f) => f.id)), cfg, repos, sources: sources.map((x) => { let had: Set<string> | undefined; return { path: x.path, id: x.id, commits: x.commits, ...(x.stuck ? { stuck: true } : {}), shared: () => (had ??= onceShared(x)) }; }) });
    if (models) await settleUnclear(sources.filter((x) => x.uses.length && !x.stuck).map((x) => x.path), (path, see) => lookBack(sources.find((x) => x.path === path)!, models!, see));
  }
  catch (e) { notes.push(`The history of findings could not be saved: ${quote((e as Error).message, 120)}.`); }
  const result: Scan = { at, findings: sortFindings(shown), notes, sources: sources.map((x) => ({ project: basename(x.path), say: x.say })), firstRun, ignored: unique.filter((f) => !f.left && !shown.includes(f) && !said.includes(f)).length, ...(said.length || unique.some((f) => f.left) ? { left: [...unique.filter((f) => f.left), ...said].map(leftOf) } : {}) };
  dropCopies(sources.flatMap((x) => x.uses));
  if (save) { saveScan(result); savePage(result); }
  return result;
}
