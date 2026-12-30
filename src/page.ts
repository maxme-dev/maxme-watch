// The report as a page on this computer. It loads nothing and runs nothing. Names in it come from other people's packages, so every one is escaped.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { noStart, route } from "./fix.js";
import { bandOf, BANDS } from "./score.js";
import { loadAutos, loadConfig, stateDir, type Auto, type Scan } from "./state.js";
import { sayLeft } from "./leftout.js";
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
  if (/^(?:secret|front|env|keys|keys-test|files|scripts|left):/.test(f.id)) return "you";
  const r = route(f);
  const whose = r.kind === "package" || r.kind === "change" ? "watch" : r.kind === "hand" && f.check !== "tooling" ? "agree" : "you";
  return whose !== "you" && noStart(f) ? "you" : whose;
}
const WHO: Record<Who, (n: number) => string> = {
  watch: (n) => `Watch can prepare it: /maxwatch:fix ${n}`,
  agree: (n) => `Watch prepares a draft after you agree the plan: /maxwatch:fix ${n}`,
  you: () => "You",
  approve: (n) => `You decide: /maxwatch:approve ${n}`,
  none: () => "Nothing to do now",
};

/** What kind of problem it is, in words. */
export type Kind = "package" | "key" | "code" | "web" | "old" | "setup";
export const KINDS: [Kind, string][] = [["package", "Vulnerable package"], ["key", "Exposed key or file"], ["code", "Risky code"], ["web", "Website or cloud"], ["old", "Old or changing"], ["setup", "Claude and tools"]];
/** Undefined for what couldn't be checked: nobody knows whether that is a problem. */
export function kindOf(f: Finding): Kind | undefined {
  if (f.outcome === "unknown") return undefined;
  if (/^(?:secret|front|env|keys|keys-test|keys-open|files|left):/.test(f.id)) return "key";
  if (f.id.startsWith("security:") || f.advisory || f.id.startsWith("samples:")) return "package";
  if (f.check === "code") return "code";
  if (f.check === "site" || f.check === "cloud") return "web";
  return f.check === "api" || f.check === "package" || f.outcome === "deadline" || f.outcome === "broken" ? "old" : "setup";
}

/** The fix in a few words, for a list. */
export function short(f: Finding): string {
  const w = who(f);
  if (f.advisory && f.action !== "remove") return !f.available ? "No single version fixes everything reported" : w === "watch" ? `Update to ${f.available}. Watch can prepare it` : route(f).kind === "package" ? `Update to ${f.available}` : `Update to ${f.available}, a major update to plan first`;
  if (f.action === "remove" && f.advisory) return "Remove it now";
  return { watch: "Watch can prepare the fix", agree: "Watch can prepare a draft, after you agree the plan", you: "Needs you", approve: "Waits for your approval", none: f.outcome === "unknown" ? "Not checked" : "Nothing to do now" }[w];
}

/** The projects a finding is about. */
const projectsOf = (f: Finding): string[] => {
  const at = f.id.match(/^(?:secret|login|route|workflow|database|front|env|cross|html|record):([^:]+):/)?.[1];
  return at ? [at.slice(at.lastIndexOf("/") + 1)] : f.id.startsWith("major:") || f.id.startsWith("samples:") ? [f.id.slice(f.id.indexOf(":") + 1)] : f.check === "package" || f.check === "code" ? (f.scopes ?? []) : [...new Set((f.matches ?? []).map((m) => m.repo))];
};

/** What happened with automatic pull requests, for the projects where they are on. */
export function autoNow(): [string, Auto][] { const on = loadConfig().auto ?? [], known = loadAutos(); return on.flatMap((p) => (known[p] ? [[p.slice(p.lastIndexOf("/") + 1), known[p]] as [string, Auto]] : [])); }

/** Without this, low counts would look like good news. */
export function missed(s: Scan): string | undefined {
  const f = s.findings.find((x) => x.id === "unknown:osv") ?? s.findings.find((x) => x.id === "unknown:osv-part");
  return f && (f.id === "unknown:osv" ? "Known vulnerabilities could not be looked up this time, so these counts leave out every vulnerable package. Check again later." : "Known vulnerabilities could only partly be looked up this time, so these counts can be too low.");
}

/** Counts and the first few, for the chat. */
export function summary(s: Scan, path?: string): string[] {
  const rated = s.findings.map((f, i) => ({ f, n: i + 1 })).filter((x) => x.f.rating && x.f.outcome !== "ignore");
  const gap = missed(s);
  if (!rated.length) return gap ? [gap, ""] : [];
  const count = BANDS.map((b) => `${b.title}: ${rated.filter((x) => bandOf(x.f.rating!.score) === b).length}`);
  const top = [...rated].sort((a, b) => b.f.rating!.score - a.f.rating!.score || a.n - b.n).slice(0, 5);
  return [...(gap ? [gap, ""] : []), `Scores: ${count.join(", ")}. A score says how soon to look, not that something can be attacked.`, "", "First to look at:", ...top.map(({ f, n }) => `- ${f.rating!.score}: ${quote(f.item, 100)} (finding ${n})`), ...(path ? ["", `The whole report as a page: ${path}`] : []), ""];
}

// MAXME's design system: the brand red is only for the logo's check mark and links. A label's color says how soon to look, always with the words next to it. The type of problem is in plain gray words.
const CSS = `:root{color-scheme:light dark;--bg:#fff;--ink:#000;--muted:#5c5c5c;--line:#d6d6d6;--fill:#f2f2f2;--brand:#e4002b;--accent:#e4002b;--now:#b81d28;--now-bg:#fdeced;--week:#855900;--week-bg:#fdf3dc}
@media(prefers-color-scheme:dark){:root{--bg:#0e0e0e;--ink:#f4f4f4;--muted:#a9a9a9;--line:#3a3a3a;--fill:#1b1b1b;--accent:#ff4d63;--now:#ff8b84;--now-bg:#3a1517;--week:#e3b341;--week-bg:#33260a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Archivo,Helvetica,Arial,sans-serif}main{max-width:960px;margin:0 auto;padding:48px 20px}
h1,h2{font-weight:800;font-stretch:112%;letter-spacing:-.02em;line-height:1.05}h1{font-size:52px;margin:32px 0 16px}h2{font-size:38px;margin:48px 0 16px;border-top:6px solid var(--ink);padding-top:16px}h3{font-size:21px;font-weight:700;line-height:1.2;margin:32px 0 8px;overflow-wrap:anywhere}
.logo{display:block;height:28px;width:auto}.logo path{fill:var(--ink)}.logo .check{fill:var(--brand)}
p{margin:8px 0;max-width:72ch}.lead{font-size:19px;line-height:1.45}.dim{color:var(--muted)}a{color:var(--accent)}code{font:14px/1.5 ui-monospace,Menlo,monospace;overflow-wrap:anywhere}:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.bar{display:flex;gap:3px;height:12px;margin:32px 0 20px}.bar span{min-width:6px}.b-now{background:var(--now)}.b-week{background:#d29922}.b-later{background:var(--muted)}.b-low{background:var(--line)}
.counts{display:grid;grid-template-columns:repeat(4,1fr);gap:20px;margin:0 0 32px;padding:0;list-style:none}.counts b{display:block;font-size:38px;font-weight:800;font-stretch:112%;line-height:1.05;letter-spacing:-.02em;margin-bottom:8px}.counts .dim{display:block;font-size:14px;margin-top:4px}
.s{display:inline-block;padding:3px 8px;border:1px solid;font-size:14px;font-weight:700;line-height:1.3;white-space:nowrap;align-self:start;justify-self:start;font-variant-numeric:tabular-nums}.s::before{content:"";display:inline-block;width:6px;height:6px;border-radius:3px;background:currentColor;margin-right:7px;vertical-align:2px}.s b{margin-left:6px}.now{color:var(--now);background:var(--now-bg)}.week{color:var(--week);background:var(--week-bg)}.later{color:var(--ink);background:var(--fill);border-color:var(--line)}.low{color:var(--muted);border-color:var(--line)}
.k{font-size:14px;color:var(--muted);white-space:nowrap}
.kinds{display:flex;flex-wrap:wrap;gap:4px 20px;margin:12px 0 0;padding:0;list-style:none}.kinds b{margin-left:6px;font-size:14px}
table{width:100%;border-collapse:collapse}th,td{text-align:left;vertical-align:top;padding:12px 20px 12px 0;border-bottom:1px solid var(--line)}th{font-size:14px;font-weight:700;color:var(--muted);border-bottom:2px solid var(--ink)}th:last-child,td:last-child{padding-right:0}.wide{overflow-x:auto}
details{border-bottom:1px solid var(--line)}summary{cursor:pointer;display:grid;grid-template-columns:112px 1fr auto 20px;gap:0 16px;padding:12px 0;list-style:none;overflow-wrap:anywhere}summary::-webkit-details-marker{display:none}summary::after{content:"+";grid-column:4;font-weight:800;font-size:21px;line-height:1.2;width:20px;text-align:center}details[open]>summary::after{content:"-"}summary:hover{background:var(--fill)}.name{min-width:0;font-weight:700}.name .dim{font-weight:400}.fix{display:block;color:var(--muted);font-size:14px;font-weight:400}
details>div{padding:0 0 20px 128px}.more>div{padding-left:0}dl{display:grid;grid-template-columns:max-content 1fr;gap:8px 20px;margin:0}dt{color:var(--muted)}dd{margin:0;overflow-wrap:anywhere;min-width:0}
@media(max-width:640px){h1{font-size:38px}h2{font-size:28px}.counts{grid-template-columns:1fr 1fr}details>div{padding-left:0}summary{grid-template-columns:1fr auto 20px;gap:6px 12px}summary::after{grid-column:3;grid-row:1}summary .s{grid-column:1;grid-row:1}summary .k{grid-column:2;grid-row:1}.name{grid-column:1/-1;grid-row:2}dl{grid-template-columns:1fr;gap:0}dd{margin-bottom:8px}th,td{padding-right:14px}table{min-width:640px}}`;

const LOGO = `<svg class="logo" viewBox="0 0 373 60" role="img" aria-label="MAXME"><path d="M0 0h15v60h-15z"/><path d="M69 0h15v60h-15z"/><path class="check" d="M20 14L36 32L64 0V24L36 56L20 38Z"/><path d="M91 60L115 0H133L157 60H140L124 17L108 60Z"/><path d="M109 36H139L143 49H105Z"/><path d="M165 0H184L197 18.5L210 0H229L206.8 29.5L230 60H211L197 41L183 60H164L187.2 29.5Z"/><path d="M239 60V0H255L277 27L299 0H315V60H300V22.5L277 50.5L254 22.5V60Z"/><path d="M326 0h47v14h-32v9.5h28v13h-28v9.5h32v14h-47z"/></svg>`;

/** Archivo, kept with the plugin so that the page loads nothing. Without it the page uses the computer's own font. */
function font(): string {
  for (const at of ["./fonts/archivo.woff2", "../plugin/fonts/archivo.woff2"]) {
    try { return `@font-face{font-family:Archivo;font-weight:400 800;font-stretch:100% 112%;src:url(data:font/woff2;base64,${readFileSync(new URL(at, import.meta.url)).toString("base64")}) format("woff2")}`; } catch { /* the next place, or no font */ }
  }
  return "";
}

const up = (t: string) => t.slice(0, 1).toUpperCase() + t.slice(1);
const band = (b: (typeof BANDS)[number], score?: number) => `<span class="s ${b.band}">${score === undefined ? b.title : `${b.title}<b>${score}</b>`}</span>`;
const mark = (f: Finding) => (f.rating ? band(bandOf(f.rating.score), f.rating.score) : "");
const label = (words: string) => `<span class="k">${words}</span>`;
const tag = (f: Finding) => { const k = KINDS.find(([x]) => x === kindOf(f)); return k ? label(k[1]) : ""; };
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
  if (f.outcome !== "unknown") { const w = who(f), why = w === "you" && ["package", "change", "hand"].includes(route(f).kind) ? noStart(f) : undefined; rows.push(["Who", esc(`${WHO[w](n)}${why ? `. Watch can't prepare it: ${why}` : ""}`, 400)]); }
  if (f.confidence) rows.push(["How sure", f.confidence === "low" ? "Less certain. Check it before acting" : f.advisory ? "The version matches. Whether your project uses the affected part isn't checked" : "The pattern matches"]);
  const link = safeLink(f.source_url);
  if (link) rows.push(["Source", `<a href="${link.replace(/&/g, "&amp;")}" rel="noreferrer">${esc(link, 200)}</a>`]);
  return `<details><summary>${mark(f) || "<span></span>"}<span class="name">${esc(f.item, 140)} <span class="dim">(${n})</span><span class="fix">${esc(short(f), 200)}</span></span>${tag(f)}</summary><div><dl>${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl></div></details>`;
}

export function page(s: Scan, autos: [string, Auto][] = []): string {
  const every = s.findings.map((f, i) => ({ f, n: i + 1 })).filter((x) => x.f.outcome !== "ignore"), by = (a: (typeof every)[0], b: (typeof every)[0]) => (b.f.rating?.score ?? -1) - (a.f.rating?.score ?? -1) || a.n - b.n;
  const rated = every.filter((x) => x.f.rating).sort(by), approve = every.filter((x) => !x.f.rating && who(x.f) === "approve"), unknown = every.filter((x) => x.f.outcome === "unknown"), rest = every.filter((x) => !x.f.rating && !approve.includes(x) && !unknown.includes(x));
  const kinds = KINDS.flatMap(([k, title]) => { const n = every.filter((x) => kindOf(x.f) === k).length; return n ? [`<li>${label(title)}<b>${n}</b></li>`] : []; });
  const groups = new Map<string, typeof every>();
  for (const x of rated) for (const p of projectsOf(x.f).length ? projectsOf(x.f) : [""]) groups.set(p, [...(groups.get(p) ?? []), x]);
  const own = groups.get("") ?? [];
  groups.delete("");
  const list = (xs: typeof every) => xs.map(({ f, n }) => item(f, n)).join("\n"), section = (title: string, xs: typeof every, text = "") => (xs.length ? `<h2>${title} (${xs.length})</h2>${text ? `<p class="dim">${text}</p>` : ""}${list(xs)}` : "");
  // The lower ones fold away, so that a long list doesn't hide the first few.
  const folded = (xs: typeof every) => { const first = xs.filter((x) => (x.f.rating?.score ?? 0) >= 60), later = xs.slice(first.length); return first.length && later.length > 3 ? `${list(first)}<details class="more"><summary><span></span><span class="name">${later.length} with a score under 60</span></summary><div>${list(later)}</div></details>` : list(xs); };
  const projects = [...groups].sort((a, b) => by(a[1][0], b[1][0]) || a[0].localeCompare(b[0])).map(([name, xs]) => {
    const small = xs.filter((x) => who(x.f) === "watch").length;
    return `<h3>${esc(name, 100)} (${xs.length})</h3>${small > 1 ? `<p class="dim">${small} of these are small package updates that Watch can prepare.</p>` : ""}${folded(xs)}`;
  });
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'"><meta name="referrer" content="no-referrer"><title>MaxWatch report, ${esc(s.at.slice(0, 10))}</title><style>${font()}${CSS}</style></head>
<body><main>${LOGO}<h1>MaxWatch report</h1><p class="dim">${esc(s.at.slice(0, 16).replace("T", " "))} UTC. This page is only on your computer. The numbers in brackets are the ones to use in commands.</p>
${s.firstRun ? "<p>This is the first check. What you have now was recorded as the starting point. Watch has not judged whether it is safe.</p>" : ""}
${missed(s) ? `<p class="lead"><b>${missed(s)}</b></p>` : ""}
${rated.length ? `<div class="bar" aria-hidden="true">${BANDS.map((b) => { const n = rated.filter((x) => bandOf(x.f.rating!.score) === b).length; return n ? `<span class="b-${b.band}" style="flex-grow:${n}"></span>` : ""; }).join("")}</div>` : ""}
<ul class="counts">${BANDS.map((b, i) => `<li><b>${rated.filter((x) => bandOf(x.f.rating!.score) === b).length}</b>${band(b)}<span class="dim">Score ${i ? `${b.from} to ${BANDS[i - 1].from - 1}` : "80 to 100"}<br>${b.when}</span></li>`).join("")}</ul>
<p class="lead">A score says how soon to look. Watch compares versions and looks for patterns, so a high score doesn't prove that something can be attacked, and a low one doesn't mean safe.${unknown.length ? ` ${unknown.length} thing${unknown.length > 1 ? "s" : ""} could not be checked, and ${unknown.length > 1 ? "have" : "has"} no score.` : ""}</p>
${kinds.length ? `<ul class="kinds" aria-label="Types of problems">${kinds.join("")}</ul>` : ""}
${rated.length ? `<h2>First to look at</h2><div class="wide"><table><thead><tr><th>Score</th><th>Finding</th><th>Project</th><th>Why</th><th>Fix</th></tr></thead><tbody>${rated.slice(0, 5).map(({ f, n }) => `<tr><td>${mark(f)}</td><td>${esc(f.item, 100)} <span class="dim">(${n})</span><br>${tag(f)}</td><td>${projectsOf(f).slice(0, 4).map((p) => esc(p, 60)).join(", ")}</td><td>${up(f.rating!.why.map((w) => esc(w)).join("; "))}</td><td>${esc(short(f), 200)}</td></tr>`).join("")}</tbody></table></div>` : "<p>Nothing with a score was found.</p>"}
${autos.length ? `<h2>Automatic pull requests</h2><ul>${autos.map(([p, a]) => { const l = safeLink(a.pr); return `<li><b>${esc(p, 80)}</b>, ${esc(a.at.slice(0, 10))}: ${esc(a.say, 400)}${l ? ` <a href="${l.replace(/&/g, "&amp;")}" rel="noreferrer">${esc(l, 200)}</a>` : ""}</li>`; }).join("")}</ul>` : ""}
${projects.length ? `<h2>By project</h2>${projects.join("\n")}` : ""}
${section("This computer, websites and accounts", own)}
${section("Waiting for your approval", approve, "New or changed parts of your Claude setup get no score. Watch can't tell whether they are harmful.")}
${section("Other", rest)}
${section("Could not check", unknown, "None of these counts as fine.")}
${s.left?.length ? `<h2>Left out, because a person said it is no problem</h2><p>These aren't in any number. Each comes back if something about it changes.</p><ul>${s.left.map((l) => `<li>${esc(sayLeft(l), 700)}</li>`).join("")}</ul>\n` : ""}${s.sources?.length ? `<h2>Where your projects were read</h2><ul>${s.sources.map((x) => `<li><b>${esc(x.project, 80)}</b>: ${esc(x.say, 600)}</li>`).join("")}</ul>\n` : ""}<h2>Notes</h2><ul>${s.notes.map((n) => `<li>${esc(n, 600)}</li>`).join("")}${s.ignored ? `<li>${s.ignored} hidden: ignored, snoozed, found only in tests, or models retiring more than a year from now.</li>` : ""}</ul>
</main></body></html>
`;
}

/** Writes the page next to Watch's other files, readable only by you. */
export function savePage(s: Scan): string {
  const to = pagePath(), tmp = `${to}.${process.pid}.tmp`;
  if (!existsSync(stateDir())) mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  writeFileSync(tmp, page(s, autoNow()), { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, to);
  return to;
}
