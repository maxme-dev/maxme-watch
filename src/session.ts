// Runs at the start of a session. The notice reads local files only. The daily check goes online, if you turned it on.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { autoFix } from "./auto.js";
import { run } from "./fix.js";
import { sendLog } from "./log.js";
import { daily, markTold, news } from "./daily.js";
import { appliesTo, inventory } from "./inventory.js";
import { loadBaseline, loadConfig, loadDaily, loadScan, saveBaseline } from "./state.js";
import { adopt } from "./startup.js";
import { changedSince, snapshot } from "./tooling.js";
import { daysSince, isObject, quote } from "./util.js";

export function sessionMessage(cwd: string): string | null {
  const cfg = loadConfig();
  if (cfg.exclude.some((x) => appliesTo(x, cwd))) return null;
  let base = loadBaseline();
  if (!base) return "MAXME Watch hasn't checked your setup yet. Run /maxme-watch:check.";
  const now = snapshot(inventory(cfg.repos)).items, more = adopt(base, now);
  if (more) { saveBaseline(more); base = more; }
  const changed = changedSince(base, now), risky = changed.filter((f) => f.new_powers?.length || f.new_behaviour?.some((d) => d.strong));
  const fresh = news(), urgentNew = fresh.filter((f) => f.outcome === "security").length;
  const found = fresh.length ? `the daily check found ${fresh.length} new thing${fresh.length > 1 ? "s" : ""}${urgentNew ? `, ${urgentNew} about security` : ""}: ${fresh.slice(0, 3).map((f) => quote(f.item, 80)).join(", ")}` : "";
  markTold(fresh);
  if (changed.length) return `MAXME Watch: ${changed.length} thing${changed.length > 1 ? "s" : ""} changed since you last accepted your setup${risky.length ? `, ${risky.length} with new powers` : ""}: ${(risky.length ? risky : changed).slice(0, 3).map((f) => quote(f.item, 80)).join(", ")}.${found ? ` Also, ${found}.` : ""} Run /maxme-watch:check.`;
  if (found) return `MAXME Watch: ${found}. Run /maxme-watch:check.`;
  const report = loadScan(), later = loadDaily(), scan = later && (!report || later.at > report.at) ? later : report, last = scan?.at, urgent = scan?.findings.filter((f) => f.outcome === "security").length ?? 0;
  const remote = scan?.findings.filter((f) => f.id.startsWith("changed:tools:")).length ?? 0;
  if (remote) return `MAXME Watch: ${remote} remote MCP server${remote > 1 ? "s" : ""} changed ${remote > 1 ? "their" : "its"} tools, seen in the check on ${last!.slice(0, 10)}. Run /maxme-watch:check.`;
  if (urgent) return `MAXME Watch: ${urgent} security finding${urgent > 1 ? "s" : ""} from the check on ${last!.slice(0, 10)} still open. Run /maxme-watch:check.`;
  return !last || daysSince(last) > 7 ? "MAXME Watch: the last full check was over a week ago. Run /maxme-watch:check." : null;
}

/** The folder a hook runs for, or null when there is nothing to do: a cloud session has none of the user's setup. */
function hookFolder(): string | null {
  if (process.env.CLAUDE_CODE_REMOTE === "true") return null;
  let input: unknown;
  try { input = JSON.parse(readFileSync(0, "utf8")); } catch { input = {}; }
  if (isObject(input) && input.source === "compact") return null;
  return resolve(isObject(input) && typeof input.cwd === "string" ? input.cwd : process.cwd());
}

export function sessionStart(): void {
  const cwd = hookFolder();
  if (cwd === null) return;
  let message: string | null;
  try { message = sessionMessage(cwd); } catch (e) { message = `MAXME Watch could not check for changes: ${quote((e as Error).message, 120)}`; }
  if (message) process.stdout.write(JSON.stringify({ systemMessage: message }) + "\n");
}

/** Runs in the background, next to the session. Claude Code passes its output to Claude with the next prompt. */
export async function sessionDaily(): Promise<void> {
  const cwd = hookFolder();
  if (cwd === null) return;
  const before = loadDaily()?.at, found = await daily(cwd);
  let made = 0;
  try { made = await autoFix(); } catch { /* the report says what is still open */ }
  // After the pull requests, so that the log knows about them. A failure is in the next report.
  if (made || loadDaily()?.at !== before) try { sendLog(run); } catch { /* nobody is there to tell */ }
  // Counts only: names and addresses come from other people's packages and projects.
  const line = [found, made && !loadConfig().exclude.some((x) => appliesTo(x, cwd)) ? `MAXME Watch opened ${made} pull request${made > 1 ? "s" : ""} with package fixes. The user merges, nobody else. /maxme-watch:check shows the link${made > 1 ? "s" : ""}.` : ""].filter(Boolean).join(" ");
  if (line) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: line } }) + "\n");
}
