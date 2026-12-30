// The daily check: a full check in the background of the first session of a day, if you turned it on. It runs again when a project with open problems changed on GitHub, so that a fix is noted.
// It never touches the last report, so the numbers you approve or ignore by stay the ones you saw.
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { loadHistory, withOpen } from "./history.js";
import { appliesTo } from "./inventory.js";
import { scan } from "./scan.js";
import { movedOn } from "./sources.js";
import { fingerprint, loadBaseline, loadConfig, loadDaily, loadScan, saveDaily, stateDir, type Scan } from "./state.js";
import type { Finding } from "./types.js";
import { basename, join } from "node:path";

/** Which findings are news. An update counts once, not again for every later version, unless its powers change. */
const key = (f: Finding) => (f.outcome === "update" ? `${f.id}\0${f.new_powers?.length ?? 0}${f.new_behaviour?.some((d) => d.strong) ? "\0serious" : ""}` : `${f.id}\0${fingerprint(f)}`);
/** Keys left on the computer count one by one, so that only a new one is news. */
const keysOf = (f: Finding) => f.marks?.map((m) => `${f.id}\0${m}`) ?? [key(f)];
// Local changes are left out: the session notice already sees those without a full check.
const isNews = (f: Finding) => ["security", "deadline", "affects", "broken", "update"].includes(f.outcome) || f.id.startsWith("changed:tools:") || f.id.startsWith("scripts-start:");

/** What the daily check found that you haven't been told, in a report or a notice. */
export function news(): Finding[] {
  const d = loadDaily(), last = loadScan();
  if (!d || (last && last.at >= d.at)) return [];
  const known = new Set([...(last?.findings ?? []).flatMap(keysOf), ...d.told]);
  return d.findings.filter((f) => isNews(f) && keysOf(f).some((k) => !known.has(k)));
}
export function markTold(fs: Finding[]): void { const d = loadDaily(); if (d && fs.length) saveDaily({ ...d, told: [...new Set([...d.told, ...fs.flatMap(keysOf)])] }); }

const sameDay = (a: string, b: Date) => new Date(a).toDateString() === b.toDateString();
export function isDue(now = new Date()): boolean {
  if (!loadConfig().daily || !loadBaseline()) return false; // the first check is yours to run: it records the starting point
  // The history says when the last check was added to it. An older Watch, still open in another session, can check without doing that.
  const at = loadHistory()?.checked?.at;
  return !at || !sameDay(at, now);
}

const HOUR = 36e5, SOON = 5 * 6e4;
/** Whether a project with an open problem changed on GitHub since the last check. */
async function changed(): Promise<"new" | "again" | undefined> {
  const cfg = loadConfig(), h = loadHistory();
  if (!cfg.daily || !h) return undefined;
  const open = withOpen(h);
  return movedOn(cfg.repos.filter((r) => open.has(basename(r))), h.commits ?? {});
}

/** One try an hour at most, so many short sessions can't each start a check. Five minutes are enough when something changed. */
export function claim(now = Date.now(), every = HOUR): boolean {
  const lock = join(stateDir(), "daily.lock");
  try { if (now - statSync(lock).mtimeMs < every) return false; rmSync(lock, { force: true }); } catch { /* no earlier try */ }
  try { mkdirSync(stateDir(), { recursive: true, mode: 0o700 }); writeFileSync(lock, "", { flag: "wx", mode: 0o600 }); return true; } catch { return false; }
}

const online = async () => { try { await fetch("https://api.osv.dev/", { method: "HEAD", signal: AbortSignal.timeout(10_000) }); return true; } catch { return false; } };

/** Runs the check if one is due. Returns a line for Claude, with counts only: names come from other people's packages. */
export async function daily(cwd: string, look: { online: () => Promise<boolean>; changed: typeof changed; scan: () => Promise<Scan> } = { online, changed, scan: () => scan(loadConfig(), false) }): Promise<string | null> {
  const due = isDue(), why = due ? undefined : await look.changed();
  if (!due && !why) return null;
  if (!claim(Date.now(), why === "new" ? SOON : HOUR) || !(await look.online())) return null;
  const s = await look.scan(), before = loadDaily(), last = loadScan();
  // A lookup that failed can't clear a known problem.
  if (s.findings.some((f) => f.id.startsWith("unknown:osv"))) {
    const old = (before && (!last || before.at > last.at) ? before : last)?.findings.filter((f) => f.outcome === "security" && f.check === "package") ?? [];
    s.findings.push(...old.filter((f) => !s.findings.some((x) => x.id === f.id)));
  }
  const cloudless = s.findings.filter((f) => f.id.startsWith("unknown:cloud:")).map((f) => f.id.slice("unknown:".length));
  if (cloudless.length) {
    const old = (before && (!last || before.at > last.at) ? before : last)?.findings.filter((f) => f.outcome === "security" && cloudless.some((c) => f.id.startsWith(`${c}:`))) ?? [];
    s.findings.push(...old.filter((f) => !s.findings.some((x) => x.id === f.id)));
  }
  // The same for a website that didn't answer, or only in part.
  const silent = s.findings.flatMap((f) => { const [, kind, host] = f.id.match(/^unknown:(site|scripts|keys|files):(.+)$/) ?? []; return !kind ? [] : kind === "site" ? [`scripts:${host}`, `keys:${host}`, `files:${host}`] : [`${kind}:${host}`]; });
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
