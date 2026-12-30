import { existsSync } from "node:fs";
import { firstResult } from "./first.js";
import { autoNow, pagePath, summary } from "./page.js";
import { bandOf } from "./score.js";
import { sayLeft } from "./leftout.js";
import type { Scan } from "./state.js";
import type { Does, Finding, Outcome, Power } from "./types.js";
import { quote } from "./util.js";

const TITLES: Record<Outcome, string> = {
  security: "Security", changed: "Changed since you last accepted it", deadline: "Has a deadline", affects: "May affect your code", broken: "Broken or abandoned", update: "Updates",
  notice: "Worth knowing", wait: "Too new, waiting", unknown: "Could not check", ignore: "Ignored",
};
const POWER: Record<Power["type"], string> = { hook: "runs by itself", permission: "pre-approved tool", mcp: "MCP server", network: "contacts", script: "script" };

const DOES: Record<Does["kind"], string> = { download: "downloads and runs", hidden: "hides what it runs:", secret: "names or reads", startup: "names", unread: "has", run: "starts", eval: "runs", write: "", connect: "connects" };
const says = (d: Does) => `${`${DOES[d.kind]} ${quote(d.detail, 100)}`.trim()} (${quote(d.file, 100)}${d.line ? `:${d.line}` : ""})`;

/** One line for a list of findings. */
export function brief(f: Finding, n: number): string {
  const ps = f.new_powers ?? [], more = ps.length - 2;
  const risky = f.new_behaviour?.filter((d) => d.strong) ?? [];
  return `${n}. ${quote(f.item, 100)}${f.installed && f.available ? ` ${quote(f.installed, 30)} → ${quote(f.available, 30)}` : ""}${ps.length ? `: ${ps.slice(0, 2).map((p) => `${f.check === "site" ? "loads" : POWER[p.type]} “${quote(p.detail, 80)}”`).join("; ")}${more > 0 ? `; and ${more} more` : ""}` : ""}${risky.length ? `${ps.length ? "; " : ": "}${risky.slice(0, 2).map(says).join("; ")}${risky.length > 2 ? `; and ${risky.length - 2} more to look at` : ""}` : ""}`;
}

export function describe(f: Finding, n: number, long = false): string {
  const lines = [`${n}. **${quote(f.item, 140)}**: ${quote(f.change, 400)}`], add = (s: string) => lines.push(`   - ${s}`), cap = long ? 40 : 6;
  if (f.rating) add(`Score: ${f.rating.score} of 100, ${bandOf(f.rating.score).title.toLowerCase()} (${f.rating.why.map((w) => quote(w, 100)).join("; ")})`);
  if (f.installed && f.available) add(`${quote(f.installed, 60)} → ${quote(f.available, 60)}${f.released_at ? `, released ${f.released_at}` : ""}`);
  else if (f.released_at) add(`Dated ${f.released_at}`);
  if (f.new_powers?.length) {
    // Scripts come last: a new file matters less than a new hook.
    const ps = [...f.new_powers].sort((a, b) => ["hook", "mcp", "permission", "network", "script"].indexOf(a.type) - ["hook", "mcp", "permission", "network", "script"].indexOf(b.type));
    add(`${f.check === "site" ? "Loads code from" : "New powers"} (${ps.length}): ${ps.slice(0, cap).map((p) => `${f.check === "site" ? "" : `${POWER[p.type]} `}“${quote(p.detail, long ? 200 : 90)}”`).join("; ")}${ps.length > cap ? `; and ${ps.length - cap} more` : ""}`);
  } else if (f.plugin) add("No new hooks, permissions, MCP servers, scripts or addresses found");
  if (f.new_behaviour?.length) {
    const strong = f.new_behaviour.filter((d) => d.strong), rest = f.new_behaviour.filter((d) => !d.strong), lead = f.behaviour_whole ? "in the changed files" : "new in the scripts";
    if (strong.length) add(`Look at this first, ${lead} (${strong.length}): ${strong.slice(0, cap).map(says).join("; ")}${strong.length > cap ? `; and ${strong.length - cap} more` : ""}`);
    if (rest.length) add(`${strong.length ? "Also" : `What is`} ${lead} (${rest.length}): ${rest.slice(0, cap).map(says).join("; ")}${rest.length > cap ? `; and ${rest.length - cap} more` : ""}`);
  }
  if (f.changed_files?.length) add(`${f.id.startsWith("changed:tools:") ? "Tools" : "Files"} changed (${f.changed_files.length}): ${f.changed_files.slice(0, cap).map((x) => quote(x, 100)).join(", ")}${f.changed_files.length > cap ? ", …" : ""}`);
  if (f.packages?.length) add(`${f.packages.slice(0, long ? 200 : 8).map((x) => quote(x, 80)).join(", ")}${!long && f.packages.length > 8 ? `, and ${f.packages.length - 8} more (all of them: list --json)` : ""}`);
  if (f.entries?.length) { const n = long ? 60 : 4; f.entries.slice(0, n).forEach((e) => add(quote(e, 200))); if (f.entries.length > n) add(`and ${f.entries.length - n} more (all of them: list --json)`); }
  if (f.matches?.length) { const ms = [...f.matches].sort((a, b) => ["live", "config", "doc", "test"].indexOf(a.kind) - ["live", "config", "doc", "test"].indexOf(b.kind)); add(`Found in: ${ms.slice(0, cap).map((m) => `${quote(m.repo, 60)}/${quote(m.file, 160)}:${m.line} (${m.kind})`).join(", ")}${ms.length > cap ? `, and ${ms.length - cap} more` : ""}`); }
  if (f.scopes?.length && !f.item.includes(f.scopes[0])) add(`Where: ${f.scopes.slice(0, 8).map((x) => quote(x, 100)).join(", ")}`);
  if (f.next) add(quote(f.next, 400));
  if (f.confidence === "low") add("Less certain: check it before acting");
  if (f.source_url) add(`Source: ${f.source_url}`);
  return lines.join("\n");
}

export function digest(s: Scan): string {
  const out = [`# MaxWatch, ${s.at.slice(0, 10)}`, ""];
  if (s.firstRun) out.push("This is the first check. What you have installed now was recorded as the starting point. MaxWatch has not judged whether it is safe.", "", ...firstResult(s));
  const real = s.findings.filter((f) => f.outcome !== "unknown").length, unknown = s.findings.length - real;
  out.push(real ? `${real} finding${real > 1 ? "s" : ""}${unknown ? `, and ${unknown} thing${unknown > 1 ? "s" : ""} that could not be checked` : ""}.` : unknown ? `Nothing found, but ${unknown} thing${unknown > 1 ? "s" : ""} could not be checked.` : "Nothing found.", "");
  out.push(...summary(s, existsSync(pagePath()) ? pagePath() : undefined));
  const autos = autoNow();
  if (autos.length) out.push("## Automatic pull requests", "", ...autos.map(([p, a]) => `- ${quote(p, 80)}, ${a.at.slice(0, 10)}: ${quote(a.say, 400)}${a.pr && /^https:\/\/github\.com\/[\w./-]+$/.test(a.pr) ? ` ${a.pr}` : ""}`), "");
  let last: Outcome | undefined;
  s.findings.forEach((f, i) => { if (f.outcome !== last) { out.push(`## ${TITLES[f.outcome]}`, ""); last = f.outcome; } out.push(describe(f, i + 1), ""); });
  if (s.left?.length) out.push("## Left out, because a person said it is no problem", "", "These aren't in any number. Each comes back if something about it changes.", "", ...s.left.map((l) => `- ${sayLeft(l)}`), "");
  if (s.sources?.length) out.push("## Where your projects were read", "", ...s.sources.map((x) => `- ${quote(x.project, 80)}: ${quote(x.say, 600)}`), "");
  out.push("## Notes", "", ...s.notes.map((n) => `- ${n}`));
  if (s.ignored) out.push(`- ${s.ignored} hidden: for some days by you, found only in tests, or models retiring more than a year from now.`);
  return out.join("\n") + "\n";
}
