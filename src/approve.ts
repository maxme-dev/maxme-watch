// Changes the user's setup. It needs a person, at a terminal or in a form (forms.ts), so Claude can't approve for you.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { inventory } from "./inventory.js";
import { allow } from "./pages.js";
import { toolSnapshots } from "./remote.js";
import { describe } from "./report.js";
import { needsPlaces } from "./leftout.js";
import { toBaseline } from "./scan.js";
import { fingerprint, loadBaseline, loadConfig, loadDecisions, loadScan, saveBaseline, saveDecisions, saveScan, type Scan } from "./state.js";
import { checkPlugins, snapshot } from "./tooling.js";
import type { Finding } from "./types.js";
import { tilde } from "./util.js";

export function refusal(env = process.env, tty = Boolean(process.stdin.isTTY && process.stdout.isTTY)): string | null {
  if (env.CLAUDECODE) return "Only you can approve. Type /maxwatch:approve in Claude Code, which asks you in a form, or run this in your own terminal.";
  return tty ? null : "Only a person can approve. Run this in a terminal window.";
}

export function pick(s: Scan | undefined, args: string[]): Finding[] {
  if (!s) throw new Error("Nothing has been checked yet. Run a check first.");
  if (!args.length) throw new Error("Say which finding, by its number in the last check.");
  return args.map((a) => { const f = /^\d+$/.test(a) ? s.findings[Number(a) - 1] : undefined; if (!f) throw new Error(`There is no finding ${a} in the last check.`); return f; });
}

export type Run = (args: string[], cwd?: string) => boolean;
const claude: Run = (args, cwd) => spawnSync("claude", args, { cwd, stdio: "inherit", shell: process.platform === "win32" }).status === 0;
/** Takes a finding that was dealt with out of the last report, without moving the numbers. */
export const drop = (done: Finding) => { const s = loadScan(); if (s) saveScan({ ...s, findings: s.findings.map((f) => (f.id === done.id ? { ...f, outcome: "ignore" as const, change: "Done", new_powers: [], new_behaviour: undefined, changed_files: [], plugin: undefined, baselineKeys: undefined } : f)) }); };

/** Installs one plugin update, and only the exact content that was reviewed. */
export async function applyPlugin(f: Finding, run = claude, say: (s: string) => void = console.log): Promise<boolean> {
  const cfg = loadConfig(), want = f.plugin!, market = want.id.slice(want.id.lastIndexOf("@") + 1);
  const repos = cfg.repos.filter((r) => existsSync(r));
  say("Checking that the update is still the one you reviewed…");
  const before = inventory(repos), only = { ...before, plugins: before.plugins.filter((p) => p.id === want.id) };
  const again = (await checkPlugins(only, cfg)).find((x) => x.plugin?.id === want.id);
  if (again?.plugin?.hash !== want.hash) { say(again ? "Stopped: the update has changed since the last check. Run a check again and review the new version." : "Stopped: the update could not be confirmed. It may already be installed, or its source could not be reached. Run a check again."); return false; }
  if (!run(["plugin", "marketplace", "update", market])) { say("Stopped: Claude Code could not refresh the marketplace. Nothing was updated."); return false; }
  let ok = true;
  for (const i of want.installs) {
    if (i.projectPath && !existsSync(i.projectPath)) { say(`Skipped ${tilde(i.projectPath)}: the folder is missing.`); ok = false; continue; }
    if (!run(["plugin", "update", want.id, "--scope", i.scope], i.projectPath)) { say(`Claude Code could not update it at ${i.scope} scope.`); ok = false; }
  }
  const items = snapshot(inventory(repos)).items, base = loadBaseline() ?? {};
  for (const i of want.installs) {
    const s = items.find((x) => x.key === `plugin:${want.id}:${i.scope}${i.projectPath ? `:${i.projectPath}` : ""}`);
    if (s?.hash === want.hash) base[s.key] = toBaseline(s, "you");
    else { ok = false; say(s ? `Warning: what is installed at ${i.scope} scope is not what you reviewed. The next check will list the difference.` : `The ${i.scope} install could not be confirmed.`); }
  }
  saveBaseline(base);
  return ok;
}

/** Accepts what was reviewed. Returns why not, if it has changed again since. */
export async function accept(f: Finding, tools = toolSnapshots): Promise<string | null> {
  // Allows only the places that were shown, so whatever the site does by now can't slip in.
  if (f.scripts) { const start = f.id.startsWith("scripts-start:"), key = f.baselineKeys![0]; allow(key.slice("scripts:".length), f.scripts, start ? "you" : loadBaseline()?.[key]?.approved_by ?? "you"); return null; }
  const inv = inventory(loadConfig().repos.filter((r) => existsSync(r))), keys = f.baselineKeys ?? [], remote = new Set(keys.filter((k) => k.startsWith("tools:")));
  const items = [...snapshot(inv).items, ...(remote.size ? (await tools(inv, remote)).items : [])], now = keys.map((k) => items.find((x) => x.key === k));
  if (now.some((s, i) => !s || (f.seen && s.hash !== f.seen[keys[i]]))) return "Stopped: it has changed again, or can't be read now. Run a check again and review the new state.";
  const base = loadBaseline() ?? {};
  for (const s of now) base[s!.key] = toBaseline(s!, "you");
  saveBaseline(base);
  return null;
}

export async function approve(args: string[]): Promise<number> {
  const no = refusal();
  if (no) { console.error(no); return 2; }
  const chosen = pick(loadScan(), args), rl = createInterface({ input: process.stdin, output: process.stdout });
  let failed = 0;
  try {
    for (const [n, f] of chosen.entries()) {
      console.log(`\n${describe(f, Number(args[n]), true)}\n`);
      if (f.plugin) {
        if (f.outcome === "wait") console.log(`This version is less than ${loadConfig().waitDays} days old. Waiting gives others time to find problems.`);
        const name = f.plugin.id.split("@")[0];
        if ((await rl.question(`Type ${name} to install this update, or press Enter to skip: `)).trim() !== name) { console.log("Skipped."); continue; }
        if (await applyPlugin(f)) { console.log("Updated. Restart Claude Code, or run /reload-plugins, to load it."); drop(f); } else failed++;
      } else if (f.baselineKeys) {
        if ((await rl.question("Type yes to accept what is there now, or press Enter to skip: ")).trim().toLowerCase() !== "yes") { console.log("Skipped."); continue; }
        const left = await accept(f);
        if (left) { console.log(left); failed++; } else { drop(f); console.log("Accepted."); }
      } else console.log("Watch can't make this change itself. In Claude Code, run /maxwatch:fix with its number.");
    }
  } finally { rl.close(); }
  return failed ? 1 : 0;
}

/** Leaves a finding out as no problem until something about it changes, or hides it for a number of days. */
export function hideFinding(f: Finding, days: number): string {
  if (needsPlaces(f)) return `Not hidden: ${f.item}. The last report is from an older version, which didn't note the exact places. Run a check first, then use the new number.`;
  const d = loadDecisions();
  d[f.id] = { action: days ? "snooze" : "ignore", fingerprint: fingerprint(f), at: new Date().toISOString(), until: days ? new Date(Date.now() + days * 864e5).toISOString() : undefined, ...(f.places ? { places: f.places } : {}) };
  saveDecisions(d);
  return days ? `Hidden for ${days} days: ${f.item}. It still counts as open, and comes back earlier if something about it changes.` : `Not a problem: ${f.item}. It no longer counts, and comes back if something about it changes.`;
}

export function hide(action: "ignore" | "snooze", args: string[]): number {
  const no = refusal();
  if (no) { console.error(no); return 2; }
  const days = action === "snooze" ? Number(args[1] ?? 14) : 0;
  if (action === "snooze" && !(days > 0 && days <= 365)) { console.error("Snooze takes a finding number and a number of days, up to 365."); return 2; }
  for (const f of pick(loadScan(), action === "snooze" ? args.slice(0, 1) : args)) console.log(hideFinding(f, days));
  return 0;
}
