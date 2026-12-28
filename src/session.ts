// Runs at the start of a session. Local files only, no network, and silent when nothing changed.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { appliesTo, inventory } from "./inventory.js";
import { loadBaseline, loadConfig, loadScan } from "./state.js";
import { changedSince, snapshot } from "./tooling.js";
import { daysSince, isObject, quote } from "./util.js";

export function sessionMessage(cwd: string): string | null {
  const cfg = loadConfig();
  if (cfg.exclude.some((x) => appliesTo(x, cwd))) return null;
  const base = loadBaseline();
  if (!base) return "MAXME Watch hasn't checked your setup yet. Run /maxme-watch:check.";
  const changed = changedSince(base, snapshot(inventory(cfg.repos)).items), risky = changed.filter((f) => f.new_powers?.length);
  if (changed.length) return `MAXME Watch: ${changed.length} thing${changed.length > 1 ? "s" : ""} changed since you last accepted your setup${risky.length ? `, ${risky.length} with new powers` : ""}: ${(risky.length ? risky : changed).slice(0, 3).map((f) => quote(f.item, 80)).join(", ")}. Run /maxme-watch:check.`;
  const scan = loadScan(), last = scan?.at, urgent = scan?.findings.filter((f) => f.outcome === "security").length ?? 0;
  const remote = scan?.findings.filter((f) => f.id.startsWith("changed:tools:")).length ?? 0;
  if (remote) return `MAXME Watch: ${remote} remote MCP server${remote > 1 ? "s" : ""} changed ${remote > 1 ? "their" : "its"} tools, seen in the check on ${last!.slice(0, 10)}. Run /maxme-watch:check.`;
  if (urgent) return `MAXME Watch: ${urgent} known security problem${urgent > 1 ? "s" : ""} from the check on ${last!.slice(0, 10)} still open. Run /maxme-watch:check.`;
  return !last || daysSince(last) > 7 ? "MAXME Watch: the last full check was over a week ago. Run /maxme-watch:check." : null;
}

export function sessionStart(): void {
  // A cloud session starts empty each time and has none of the user's setup.
  if (process.env.CLAUDE_CODE_REMOTE === "true") return;
  let input: unknown;
  try { input = JSON.parse(readFileSync(0, "utf8")); } catch { input = {}; }
  const cwd = isObject(input) && typeof input.cwd === "string" ? input.cwd : process.cwd();
  if (isObject(input) && input.source === "compact") return;
  let message: string | null;
  try { message = sessionMessage(resolve(cwd)); } catch (e) { message = `MAXME Watch could not check for changes: ${quote((e as Error).message, 120)}`; }
  if (message) process.stdout.write(JSON.stringify({ systemMessage: message }) + "\n");
}
