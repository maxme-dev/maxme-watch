// The private log: the history of findings and fixes, as a page in a private GitHub repository of yours. And the totals, which can be public.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { slug, Stop, stop, type Run } from "./fix.js";
import { fixedBy, loadHistory, saveHistory, settle, type History, type How } from "./history.js";
import { KINDS, type Kind } from "./page.js";
import { BANDS, type Band } from "./score.js";
import { loadConfig, stateDir } from "./state.js";
import { isObject, quote, sha } from "./util.js";

/** One problem as it goes to the log. No file, line, address of a key or key. */
interface Row { /** A code that is the same on every computer, and says nothing by itself. */ key?: string; project: string; kind: Kind; level: Band; score: number; what: string; first: string; gone?: string; how?: How; hidden?: true; pr?: string; alone?: true }
/** What one computer writes. */
export interface Part { computer: string; since: string; problems: Row[] }

const MARK = "<!-- Written by MAXME Watch. Changes made by hand are lost. -->", REPO = /^[\w][\w.-]*\/[\w.-]+$/;
const title = (b: Band) => BANDS.find((x) => x.band === b)!.title, kindTitle = (k: Kind) => KINDS.find(([x]) => x === k)![1], day = (at: string) => at.slice(0, 10), many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function partOf(h: History, computer: string): Part {
  const problems = Object.entries(h.problems).filter(([, p]) => p.how !== "unwatched").map(([key, p]): Row => {
    const pull = fixedBy(h, key);
    const own = p.project === "This computer";
    return { key: sha(own ? `${key}\0${computer}` : key).slice(0, 16), project: own ? computer : p.project, kind: p.kind, level: p.level, score: p.score, what: [p.what, ...(p.versions ? [p.versions.join(", ")] : [])].join(" "), first: p.first, ...(p.gone ? { gone: p.gone, how: p.how } : {}), ...(p.hidden && !p.gone ? { hidden: true as const } : {}), ...(pull ? { pr: pull.url, ...(pull.alone ? { alone: true as const } : {}) } : {}) };
  });
  return { computer, since: h.since, problems: problems.sort((a, b) => b.score - a.score || a.project.localeCompare(b.project) || a.what.localeCompare(b.what)) };
}

/** Another computer's file. It came from the network, so every part of it is checked. */
export function readPart(text: string): Part | undefined {
  let j: unknown;
  try { j = JSON.parse(text); } catch { return undefined; }
  const date = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(x);
  if (!isObject(j) || typeof j.computer !== "string" || !date(j.since) || !Array.isArray(j.problems)) return undefined;
  const rows = j.problems.filter(isObject).filter((r) => typeof r.project === "string" && typeof r.what === "string" && typeof r.score === "number" && date(r.first) && (r.key === undefined || typeof r.key === "string") && (r.gone === undefined || date(r.gone)) && KINDS.some(([k]) => k === r.kind) && BANDS.some((b) => b.band === r.level));
  return { computer: j.computer, since: j.since, problems: rows as unknown as Row[] };
}

/** The same problem on two computers counts once. It is open as long as one of them still has it. */
function together(parts: Part[]): Row[] {
  const out = new Map<string, Row>();
  for (const [i, p] of parts.entries()) for (const [n, r] of p.problems.entries()) {
    // Two problems can have the same words, so only the code says that they are one. Files from 0.14.0 have none.
    const key = r.key ?? `${i} ${n}`, had = out.get(key);
    if (!had) { out.set(key, r); continue; }
    const first = had.first < r.first ? had.first : r.first, keep = Boolean(had.gone) === Boolean(r.gone) ? (r.gone && r.gone > had.gone! ? r : had) : had.gone ? r : had;
    out.set(key, { ...keep, first });
  }
  return [...out.values()].sort((a, b) => b.score - a.score || a.project.localeCompare(b.project) || a.what.localeCompare(b.what));
}

const table = (head: string[], rows: (string | number)[][], right = 1) => [`| ${head.join(" | ")} |`, `| ${head.map((_, i) => (i >= right ? "---:" : "---")).join(" | ")} |`, ...rows.map((r) => `| ${r.join(" | ")} |`)];
const link = (url: string | undefined) => { const n = url?.match(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/(\d+)$/)?.[1]; return n ? `[pull request ${n}](${url})` : ""; };

/** The front page of the private repository. */
export function logPage(parts: Part[]): string {
  const all = together(parts), open = all.filter((r) => !r.gone && !r.hidden), fixed = all.filter((r) => r.how === "fixed").sort((a, b) => b.gone!.localeCompare(a.gone!)), hidden = all.filter((r) => !r.gone && r.hidden).length, unclear = all.filter((r) => r.how === "unclear").length;
  const start = new Set(parts.map((p) => p.since)), projects = [...new Set(open.map((r) => r.project))].map((p) => ({ p, rows: open.filter((r) => r.project === p) })).sort((a, b) => b.rows[0].score - a.rows[0].score || b.rows.length - a.rows.length);
  const counts = (rows: Row[]) => BANDS.map((b) => rows.filter((r) => r.level === b.band).length || ""), levels = BANDS.map((b) => b.title);
  const out = [MARK, "# MAXME Watch log", "", `**${open.length} open, ${fixed.length} fixed** since ${day([...start].sort()[0] ?? "")}. Written by ${parts.map((p) => quote(p.computer, 60)).sort().join(" and ")}, after a check that found something different.`, "", "Keep this repository private: it lists problems that aren't fixed yet. It never holds a key, or the file where one was found.", "", "## Open"];
  if (!open.length) out.push("", "Nothing is open.");
  else {
    out.push("", ...table(["Project", ...levels, "All"], [...projects.map(({ p, rows }) => [quote(p, 80), ...counts(rows), rows.length]), ...(projects.length > 1 ? [["**All**", ...counts(open), open.length]] : [])]));
    const top = open.filter((r) => r.level === "now" || r.level === "week");
    if (top.length) out.push("", "### Critical and High", "", ...table(["Level", "Project", "Problem", "Type", "Open since"], top.slice(0, 100).map((r) => [`${title(r.level)} ${Math.round(r.score)}`, quote(r.project, 80), quote(r.what, 140), kindTitle(r.kind), day(r.first)]), 9), ...(top.length > 100 ? ["", `And ${top.length - 100} more.`] : []));
  }
  if (hidden) out.push("", `${many(hidden, "more problem")} you hid in Watch.`);
  out.push("", "## Fixed", "");
  if (!fixed.length) out.push("Nothing yet.");
  else out.push(...table(["Fixed", "Level", "Project", "Problem", "By"], fixed.slice(0, 50).map((r) => [day(r.gone!), title(r.level), quote(r.project, 80), quote(r.what, 140), r.pr ? `${link(r.pr)}${r.alone ? ", automatic" : ""}` : ""]), 9), ...(fixed.length > 50 ? ["", `And ${fixed.length - 50} earlier ones.`] : []));
  if (unclear) out.push("", `${many(unclear, "problem")} went away without a clear fix, for example because a warning was taken back or Watch itself changed. ${unclear === 1 ? "It isn't" : "They aren't"} counted as fixed.`);
  const months = [...new Set([...all.filter((r) => !start.has(r.first)).map((r) => r.first), ...fixed.map((r) => r.gone!)].map((x) => x.slice(0, 7)))].sort().reverse(), first = all.filter((r) => start.has(r.first)).length;
  out.push("", "## By month", "", ...table(["Month", "Found", "Fixed"], [...months.map((m) => [m, all.filter((r) => !start.has(r.first) && r.first.startsWith(m)).length, fixed.filter((r) => r.gone!.startsWith(m)).length]), ["At the start", first, ""]]));
  out.push("", "A level says how soon to look. It isn't proof that something can be attacked, and an empty list doesn't mean safe. The versions of one package in a project count as one problem here, so the numbers can be lower than in Watch's report.");
  return out.join("\n") + "\n";
}

// ---- The totals

/** Fixed problems only: how many are still open is nobody else's business. */
export function totals(h: History): string {
  const fixed = Object.entries(h.problems).filter(([, p]) => p.how === "fixed"), pulls = fixed.filter(([k]) => fixedBy(h, k)).length, last = fixed.map(([, p]) => p.gone!).sort().at(-1);
  if (!fixed.length) return "Nothing that Watch found has been fixed yet.\n";
  const rows = KINDS.map(([k, t]) => ({ t, of: fixed.filter(([, p]) => p.kind === k) })).filter((x) => x.of.length), counts = (of: typeof fixed) => BANDS.map((b) => of.filter(([, p]) => p.level === b.band).length || "");
  return [...table(["Found and fixed", ...BANDS.map((b) => b.title), "All"], [...rows.map(({ t, of }) => [t, ...counts(of), of.length]), ...(rows.length > 1 ? [["**All**", ...counts(fixed), fixed.length]] : [])]), "", `From ${day(h.since)} to ${day(last!)}.${pulls ? ` ${pulls} of ${fixed.length} came from pull requests that Watch prepared.` : ""}`].join("\n") + "\n";
}
const FROM = "<!-- watch totals start -->", TO = "<!-- watch totals end -->";
export function putTotals(path: string, text: string): string {
  if (!existsSync(path)) return stop(`There is no ${path}.`);
  const s = readFileSync(path, "utf8"), a = s.indexOf(FROM), b = s.indexOf(TO);
  if (a < 0 || b < a) return stop(`Put these two lines where the table should go, then try again:\n${FROM}\n${TO}`);
  const now = `${s.slice(0, a + FROM.length)}\n\n${text}\n${s.slice(b)}`;
  if (now === s) return "Nothing changed.";
  writeFileSync(path, now);
  return `Updated ${path}. Look at it before you share it.`;
}

// ---- GitHub

/** One request with your own gh. Null when there is nothing at that address. */
function api(go: Run, args: string[], input?: string): string | null {
  const r = go("gh", ["api", ...args], stateDir(), input);
  if (r.missing) return stop("GitHub's command-line tool, gh, is not installed.");
  if (r.code === 0) return r.out;
  const said = `${r.out}\n${r.err ?? ""}`;
  return /HTTP 404/.test(said) ? null : stop(`GitHub did not answer as expected: ${quote(said.trim().split("\n").pop(), 160)}`);
}
interface There { text: string; sha: string }
function get(go: Run, repo: string, path: string): There | null {
  const out = api(go, [`repos/${repo}/contents/${path}`]);
  if (out === null) return null;
  let j: unknown;
  try { j = JSON.parse(out); } catch { /* below */ }
  return isObject(j) && typeof j.content === "string" && typeof j.sha === "string" && j.encoding === "base64" ? { text: Buffer.from(j.content, "base64").toString("utf8"), sha: j.sha } : stop(`Could not read ${path} in ${repo}.`);
}

/** Why Watch may not write there, or null. Asked before every update, because a repository can be made public later. */
export function unsafe(go: Run, repo: string): string | null {
  if (!REPO.test(repo)) return "Give the repository as owner/name.";
  const out = api(go, [`repos/${repo}`, "--jq", ".private"]);
  if (out === null) return `There is no ${repo} on GitHub, or you can't see it. Create it first, private and empty.`;
  if (out.trim().split("\n").pop() !== "true") return `${repo} is not private. The log lists problems that aren't fixed yet, so Watch doesn't write it there.`;
  const front = get(go, repo, "README.md");
  return front && !front.text.startsWith(MARK) ? `${repo} already has a README that isn't Watch's. Use an empty repository, so that nothing of yours is replaced.` : null;
}

/** Brings the private log up to date. Returns what happened, or undefined when it is off. */
export function sendLog(go: Run): string | undefined {
  const cfg = loadConfig(), had = loadHistory();
  if (!cfg.log || !had) return undefined;
  const { repo, name } = cfg.log, h = settle(had, go), done = (ok: boolean, say: string) => { saveHistory({ ...h, sent: { at: new Date().toISOString(), ok, say } }); return say; };
  try {
    const no = unsafe(go, repo);
    if (no) return done(false, `The private log was not updated. ${no}`);
    const own = `computers/${name}.json`, mine = partOf(h, name), text = JSON.stringify(mine, null, 1) + "\n", list = api(go, [`repos/${repo}/contents/computers`, "--jq", ".[].name"]), parts = [mine];
    for (const x of (list ?? "").split("\n").filter((n) => /^[\w.-]+\.json$/.test(n) && n !== `${name}.json`)) { const p = readPart(get(go, repo, `computers/${x}`)?.text ?? ""); if (!p) stop(`computers/${x} in ${repo} can't be read.`); else parts.push(p); }
    let wrote = false;
    for (const [path, now] of [[own, text], ["README.md", logPage(parts)]]) {
      const old = get(go, repo, path);
      if (old?.text === now) continue;
      api(go, ["--method", "PUT", `repos/${repo}/contents/${path}`, "--input", "-", "--silent"], JSON.stringify({ message: "Update the Watch log", content: Buffer.from(now).toString("base64"), ...(old ? { sha: old.sha } : {}) })) ?? stop(`Watch may not write to ${repo}.`);
      wrote = true;
    }
    return done(true, `${wrote ? "Updated the private log" : "The private log is up to date"}: https://github.com/${repo}`);
  } catch (e) { if (!(e instanceof Stop)) throw e; return done(false, `The private log was not updated. ${e.message}`); }
}

export const logName = () => slug(hostname().replace(/\.(?:local|lan|home)$/, "")) || "computer";
