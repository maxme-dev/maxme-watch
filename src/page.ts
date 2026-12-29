// The report as a page on this computer. It loads nothing and runs nothing. Names in it come from other people's packages, so every one is escaped.
import { chmodSync, existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { route } from "./fix.js";
import { bandOf, BANDS } from "./score.js";
import { stateDir, type Scan } from "./state.js";
import type { Finding } from "./types.js";
import { quote } from "./util.js";

export const pagePath = () => join(stateDir(), "report.html");
const esc = (x: unknown, max = 400) => quote(x, max).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export type Who = "watch" | "agree" | "you" | "approve" | "none";
/** Who does the recommended fix. */
export function who(f: Finding): Who {
  if (f.outcome === "changed" || f.id.startsWith("update:plugin:") || f.id.startsWith("startup-start:")) return "approve";
  if (["wait", "ignore", "unknown"].includes(f.outcome) || /^(?:samples|scripts-start|keys-open|modellist):|^waiting:exceptions$|^vendor:.*:rest:/.test(f.id)) return "none";
  // For these the first step is always yours, whatever Watch can do in the code afterwards.
  if (/^(?:secret|keys|keys-test|files|scripts|left):/.test(f.id)) return "you";
  const r = route(f);
  return r.kind === "package" ? "watch" : r.kind === "hand" && f.check !== "tooling" ? "agree" : "you";
}
const WHO: Record<Who, (n: number) => string> = {
  watch: (n) => `Watch can prepare it: /maxme-watch:fix ${n}`,
  agree: (n) => `Watch prepares a draft after you agree the plan: /maxme-watch:fix ${n}`,
  you: () => "You",
  approve: (n) => `You decide: /maxme-watch:approve ${n}`,
  none: () => "Nothing to do now",
};

/** The fix in a few words, for a list. */
export function short(f: Finding): string {
  const w = who(f);
  if (f.advisory && f.action !== "remove") return !f.available ? "No single version fixes everything reported" : w === "watch" ? `Update to ${f.available}. Watch can prepare it` : `Update to ${f.available}, a major update to plan first`;
  if (f.action === "remove" && f.advisory) return "Remove it now";
  return { watch: "Watch can prepare the fix", agree: "Watch can prepare a draft, after you agree the plan", you: "Needs you", approve: "Waits for your approval", none: f.outcome === "unknown" ? "Not checked" : "Nothing to do now" }[w];
}

/** The projects a finding is about. */
const projectsOf = (f: Finding): string[] => {
  const at = f.id.match(/^(?:secret|login|route|workflow):([^:]+):/)?.[1];
  return at ? [at.slice(at.lastIndexOf("/") + 1)] : f.id.startsWith("major:") || f.id.startsWith("samples:") ? [f.id.slice(f.id.indexOf(":") + 1)] : f.check === "package" || f.check === "code" ? (f.scopes ?? []) : [...new Set((f.matches ?? []).map((m) => m.repo))];
};

/** Counts and the first few, for the chat. */
export function summary(s: Scan, path?: string): string[] {
  const rated = s.findings.map((f, i) => ({ f, n: i + 1 })).filter((x) => x.f.rating && x.f.outcome !== "ignore");
  if (!rated.length) return [];
  const count = BANDS.map((b) => `${b.title}: ${rated.filter((x) => bandOf(x.f.rating!.score) === b).length}`);
  const top = [...rated].sort((a, b) => b.f.rating!.score - a.f.rating!.score || a.n - b.n).slice(0, 5);
  return [`Scores: ${count.join(", ")}. A score says how soon to look, not that something can be attacked.`, "", "First to look at:", ...top.map(({ f, n }) => `- ${f.rating!.score}: ${quote(f.item, 100)} (finding ${n})`), ...(path ? ["", `The whole report as a page: ${path}`] : []), ""];
}

const CSS = `:root{color-scheme:light dark;--bg:#fff;--fg:#1c1c1e;--dim:#62626a;--line:#dedee3;--card:#f7f7f9;--now:#b42318;--week:#a14a00;--later:#475467;--low:#62626a}
@media(prefers-color-scheme:dark){:root{--bg:#141416;--fg:#ececef;--dim:#a5a5ae;--line:#34343a;--card:#1d1d21;--now:#ff8a7a;--week:#f5ab62;--later:#b6c0d0;--low:#a5a5ae}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,sans-serif}main{max-width:900px;margin:0 auto;padding:32px 20px 64px}
h1{font-size:1.75rem;margin:0}h2{font-size:1.25rem;margin:40px 0 8px}p{margin:8px 0}.dim{color:var(--dim)}a{color:inherit}code{font-size:.9em;overflow-wrap:anywhere}
.counts{display:flex;flex-wrap:wrap;gap:12px;margin:20px 0;padding:0;list-style:none}.counts li{flex:1 1 150px;border:1px solid var(--line);border-radius:8px;padding:12px 14px}.counts b{display:block;font-size:1.6rem;line-height:1.2}
table{width:100%;border-collapse:collapse}th,td{text-align:left;vertical-align:top;padding:8px 10px 8px 0;border-bottom:1px solid var(--line)}th{font-weight:600;color:var(--dim);font-size:.9rem}td:first-child{white-space:nowrap}.wide{overflow-x:auto}
details{border-bottom:1px solid var(--line)}summary{cursor:pointer;padding:10px 0;overflow-wrap:anywhere}details>div{padding:0 0 14px 20px}dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:0}dt{color:var(--dim)}dd{margin:0;overflow-wrap:anywhere;min-width:0}
.fix{display:block;color:var(--dim);font-size:.9rem;padding-left:20px}summary:hover{background:var(--card)}.s{display:inline-block;min-width:2.2em;font-weight:700;font-variant-numeric:tabular-nums}.now{color:var(--now)}.week{color:var(--week)}.later{color:var(--later)}.low{color:var(--low)}
@media(max-width:560px){dl{grid-template-columns:1fr;gap:0}dd{margin-bottom:8px}}`;

const mark = (f: Finding) => (f.rating ? `<span class="s ${bandOf(f.rating.score).band}">${f.rating.score}</span> ` : "");
const safeLink = (u: string | undefined) => (u && /^https:\/\/[^\s"'<>\\]+$/.test(u) ? u : undefined);

function item(f: Finding, n: number): string {
  const rows: [string, string][] = [];
  if (f.rating) rows.push(["Score", `${f.rating.score} of 100, ${bandOf(f.rating.score).title.toLowerCase()}: ${f.rating.why.map((w) => esc(w)).join("; ")}`]);
  rows.push(["Found", esc(f.change, 600)]);
  if (f.installed && f.available) rows.push(["Version", `${esc(f.installed, 60)} → ${esc(f.available, 60)}`]);
  const places = projectsOf(f);
  if (places.length) rows.push([places.length > 1 ? "Projects" : "Project", places.map((p) => esc(p, 80)).join(", ")]);
  if (f.matches?.length) rows.push(["Where", `${f.matches.slice(0, 10).map((m) => `<code>${esc(`${m.repo}/${m.file}:${m.line}`, 220)}</code>`).join("<br>")}${f.matches.length > 10 ? `<br>and ${f.matches.length - 10} more` : ""}`]);
  if (f.new_powers?.length) rows.push([f.check === "site" ? "Loads from" : "New powers", f.new_powers.slice(0, 20).map((p) => esc(`${f.check === "site" ? "" : `${p.type}: `}${p.detail}`, 160)).join("<br>")]);
  if (f.new_behaviour?.length) rows.push(["Scripts", f.new_behaviour.slice(0, 20).map((d) => esc(`${d.strong ? "look first: " : ""}${d.kind}: ${d.detail} (${d.file}${d.line ? `:${d.line}` : ""})`, 220)).join("<br>")]);
  const more = [...(f.packages ?? []), ...(f.entries ?? [])];
  if (more.length) rows.push(["Details", `${more.slice(0, 40).map((x) => esc(x, 200)).join("<br>")}${more.length > 40 ? `<br>and ${more.length - 40} more` : ""}`]);
  if (f.next) rows.push([f.outcome === "unknown" ? "Next" : "Fix", esc(f.next, 600)]);
  if (f.outcome !== "unknown") rows.push(["Who", esc(WHO[who(f)](n))]);
  if (f.confidence) rows.push(["How sure", f.confidence === "low" ? "Less certain. Check it before acting" : f.advisory ? "The version matches. Whether your project uses the affected part isn't checked" : "The pattern matches"]);
  const link = safeLink(f.source_url);
  if (link) rows.push(["Source", `<a href="${link.replace(/&/g, "&amp;")}" rel="noreferrer">${esc(link, 200)}</a>`]);
  return `<details><summary>${mark(f)}${esc(f.item, 140)} <span class="dim">(${n})</span><span class="fix">${f.advisory ? `${esc(f.advisory.severity.slice(0, 1) + f.advisory.severity.slice(1).toLowerCase(), 20)}. ` : ""}${esc(short(f), 200)}</span></summary><div><dl>${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl></div></details>`;
}

export function page(s: Scan): string {
  const every = s.findings.map((f, i) => ({ f, n: i + 1 })).filter((x) => x.f.outcome !== "ignore"), by = (a: (typeof every)[0], b: (typeof every)[0]) => (b.f.rating?.score ?? -1) - (a.f.rating?.score ?? -1) || a.n - b.n;
  const rated = every.filter((x) => x.f.rating).sort(by), approve = every.filter((x) => !x.f.rating && who(x.f) === "approve"), unknown = every.filter((x) => x.f.outcome === "unknown"), rest = every.filter((x) => !x.f.rating && !approve.includes(x) && !unknown.includes(x));
  const groups = new Map<string, typeof every>();
  for (const x of rated) for (const p of projectsOf(x.f).length ? projectsOf(x.f) : [""]) groups.set(p, [...(groups.get(p) ?? []), x]);
  const own = groups.get("") ?? [];
  groups.delete("");
  const list = (xs: typeof every) => xs.map(({ f, n }) => item(f, n)).join("\n"), section = (title: string, xs: typeof every, text = "") => (xs.length ? `<h2>${title} (${xs.length})</h2>${text ? `<p class="dim">${text}</p>` : ""}${list(xs)}` : "");
  // The lower ones fold away, so that a long list doesn't hide the first few.
  const folded = (xs: typeof every) => { const first = xs.filter((x) => (x.f.rating?.score ?? 0) >= 60), later = xs.slice(first.length); return first.length && later.length > 3 ? `${list(first)}<details class="more"><summary>${later.length} with a score under 60</summary><div>${list(later)}</div></details>` : list(xs); };
  const projects = [...groups].sort((a, b) => by(a[1][0], b[1][0]) || a[0].localeCompare(b[0])).map(([name, xs]) => {
    const small = xs.filter((x) => who(x.f) === "watch").length;
    return `<h2>${esc(name, 100)} (${xs.length})</h2>${small > 1 ? `<p class="dim">${small} of these are small package updates that Watch can prepare.</p>` : ""}${folded(xs)}`;
  });
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><meta name="referrer" content="no-referrer"><title>MAXME Watch report, ${esc(s.at.slice(0, 10))}</title><style>${CSS}</style></head>
<body><main><h1>MAXME Watch report</h1><p class="dim">${esc(s.at.slice(0, 16).replace("T", " "))} UTC. This page is only on your computer. The numbers in brackets are the ones to use in commands.</p>
${s.firstRun ? "<p>This is the first check. What you have now was recorded as the starting point. Watch has not judged whether it is safe.</p>" : ""}
<ul class="counts">${BANDS.map((b, i) => `<li><b class="${b.band}">${rated.filter((x) => bandOf(x.f.rating!.score) === b).length}</b>${b.title}<br><span class="dim">${i ? `${b.from} to ${BANDS[i - 1].from - 1}` : "80 to 100"}</span></li>`).join("")}</ul>
<p>A score says how soon to look. Watch compares versions and looks for patterns, so a high score doesn't prove that something can be attacked, and a low one doesn't mean safe.${unknown.length ? ` ${unknown.length} thing${unknown.length > 1 ? "s" : ""} could not be checked, and ${unknown.length > 1 ? "have" : "has"} no score.` : ""}</p>
${rated.length ? `<h2>First to look at</h2><div class="wide"><table><thead><tr><th>Score</th><th>Finding</th><th>Project</th><th>Why</th><th>Fix</th></tr></thead><tbody>${rated.slice(0, 5).map(({ f, n }) => `<tr><td>${mark(f)}</td><td>${esc(f.item, 100)} <span class="dim">(${n})</span></td><td>${projectsOf(f).slice(0, 4).map((p) => esc(p, 60)).join(", ")}</td><td>${f.rating!.why.map((w) => esc(w)).join("; ")}</td><td>${esc(short(f), 200)}</td></tr>`).join("")}</tbody></table></div>` : "<p>Nothing with a score was found.</p>"}
${projects.join("\n")}
${section("This computer, websites and accounts", own)}
${section("Waiting for your approval", approve, "New or changed parts of your Claude setup get no score. Watch can't tell whether they are harmful.")}
${section("Other", rest)}
${section("Could not check", unknown, "None of these counts as fine.")}
<h2>Notes</h2><ul>${s.notes.map((n) => `<li>${esc(n, 600)}</li>`).join("")}${s.ignored ? `<li>${s.ignored} hidden: ignored, snoozed, found only in tests, or models retiring more than a year from now.</li>` : ""}</ul>
</main></body></html>
`;
}

/** Writes the page next to Watch's other files, readable only by you. */
export function savePage(s: Scan): string {
  const to = pagePath(), tmp = `${to}.${process.pid}.tmp`;
  if (!existsSync(stateDir())) mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  writeFileSync(tmp, page(s), { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, to);
  return to;
}
