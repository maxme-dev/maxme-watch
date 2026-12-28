import { existsSync } from "node:fs";
import { checkModels, checkVendors, retirements } from "./api.js";
import { inventory } from "./inventory.js";
import { checkPackages } from "./packages.js";
import { readRepo, type Repo } from "./repos.js";
import { isHidden, loadBaseline, loadConfig, loadDecisions, saveBaseline, saveScan, type Config, type Scan } from "./state.js";
import { changedSince, checkMcp, checkPlugins, checkSkills, snapshot, type Snapshot } from "./tooling.js";
import type { BaselineEntry, Finding, Outcome } from "./types.js";
import { tilde, today } from "./util.js";

const ORDER: Outcome[] = ["security", "changed", "deadline", "broken", "update", "notice", "wait", "unknown", "ignore"];

export const toBaseline = (s: Snapshot, by: BaselineEntry["approved_by"]): BaselineEntry => ({ hash: s.hash, label: s.label, version: s.version, powers: s.powers, files: s.files, approved_at: new Date().toISOString(), approved_by: by });

export function sortFindings(fs: Finding[]): Finding[] {
  return [...fs].sort((a, b) => ORDER.indexOf(a.outcome) - ORDER.indexOf(b.outcome) || (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || Number(Boolean(b.new_powers?.length)) - Number(Boolean(a.new_powers?.length)) || a.item.localeCompare(b.item));
}

/** Keeps one check's crash from hiding the others. */
async function guarded(name: string, check: Finding["check"], job: () => Promise<Finding[]>): Promise<Finding[]> {
  try { return await job(); } catch (e) { return [{ id: `unknown:check:${name}`, check, item: name, change: `Not checked: this check stopped with an error (${(e as Error).message.slice(0, 120)})`, outcome: "unknown", action: "review", checked_at: today() }]; }
}

export async function scan(cfg: Config = loadConfig()): Promise<Scan> {
  const notes: string[] = [], findings: Finding[] = [];
  const present = cfg.repos.filter((r) => existsSync(r));
  for (const r of cfg.repos.filter((x) => !present.includes(x))) findings.push({ id: `unknown:repo:${r}`, check: "package", item: tilde(r), change: "Not checked: the folder is missing", outcome: "unknown", action: "review", checked_at: today(), next: `Stop watching it with: watch remove ${tilde(r)}` });

  const inv = inventory(present), now = snapshot(inv), base = loadBaseline(), firstRun = !base;
  if (firstRun) saveBaseline(Object.fromEntries(now.items.map((s) => [s.key, toBaseline(s, "first run")])));
  else findings.push(...changedSince(base, now.items));
  for (const p of [...inv.problems, ...now.problems]) findings.push({ id: `unknown:read:${p}`, check: "tooling", item: "your Claude setup", change: `Not checked: ${p}`, outcome: "unknown", action: "review", checked_at: today() });

  const repos: Repo[] = [];
  for (const r of present) {
    try { const repo = readRepo(r); repos.push(repo); for (const p of repo.problems) findings.push({ id: `unknown:${r}:${p}`, check: "package", item: repo.name, change: `Not checked: ${p}`, outcome: "unknown", action: "review", checked_at: today() }); }
    catch { findings.push({ id: `unknown:repo:${r}`, check: "package", item: tilde(r), change: "Not checked: the folder could not be read", outcome: "unknown", action: "review", checked_at: today() }); }
  }

  const parts = await Promise.all([
    guarded("plugins", "tooling", () => checkPlugins(inv, cfg)),
    guarded("MCP servers", "tooling", () => checkMcp(inv, cfg)),
    guarded("skills", "tooling", async () => checkSkills(inv)),
    guarded("AI models", "api", async () => {
      if (!repos.length) return [];
      const list = await retirements();
      return list.ok ? checkModels(repos, list.value) : [{ id: "unknown:models", check: "api", item: "retired AI models", change: `Not checked: ${list.error}`, outcome: "unknown", action: "review", checked_at: today() }];
    }),
    guarded("vendor changelogs", "api", () => checkVendors(repos)),
    guarded("packages", "package", async () => { const r = await checkPackages(repos, cfg); notes.push(...r.notes); return r.findings; }),
  ]);
  findings.push(...parts.flat());

  const remote = inv.mcp.filter((m) => typeof m.def.url === "string").length;
  if (remote) notes.push(`${remote} remote MCP server${remote > 1 ? "s were" : " was"} listed but not contacted. They can change their tools without anything changing on your computer.`);
  if (inv.plugins.some((p) => p.marketplace === "synced")) notes.push("Plugins synced from claude.ai are watched for changes, but their updates can't be held.");
  if (!repos.length) notes.push("No projects are being watched, so packages and AI models were not checked.");
  notes.push(`Looked at ${inv.plugins.length} plugins, ${inv.skills.length} skills, ${inv.mcp.length} MCP servers and ${repos.length} project${repos.length === 1 ? "" : "s"}.`);

  const decisions = loadDecisions(), seen = new Set<string>(), unique = findings.filter((f) => !seen.has(f.id) && seen.add(f.id));
  const shown = unique.filter((f) => f.outcome !== "ignore" && !isHidden(f, decisions));
  const result: Scan = { at: new Date().toISOString(), findings: sortFindings(shown), notes, firstRun, ignored: unique.length - shown.length };
  saveScan(result);
  return result;
}
