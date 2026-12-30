// The log: overall numbers of what was found and fixed, as a page in a private GitHub repository of yours. And the totals of fixes, for a page of your choice.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { slug, Stop, stop, type Run } from "./fix.js";
import { fixedBy, loadHistory, saveSettled, type History, type Problem } from "./history.js";
import { KINDS, type Kind } from "./page.js";
import { BANDS, type Band } from "./score.js";
import { loadConfig, stateDir } from "./state.js";
import { isObject, quote } from "./util.js";

/** The numbers of one computer. This is all that goes to GitHub: no name of anything, no version, no words from a finding. */
type Count = Partial<Record<Kind, Partial<Record<Band, number>>>>;
export interface Part { format: 2; since: string; /** When the last check ended, to the minute. */ checked?: string; open: Count; fixed: Count; unclear: Count; /** What a person said is no problem. It is in no other number. */ out?: number; /** Fixed by pull requests that Watch prepared. */ pulls: number; /** How many of them the first check found. They are in its month too. */ start: number; months: Record<string, { found: number; fixed: number }> }

// OLD_MARK is on pages written under the old name. They are its own too.
const MARK = "<!-- Written by MaxWatch. Changes made by hand are lost. -->", OLD_MARK = MARK.replace("MaxWatch", "MAXME Watch"), REPO = /^[\w][\w.-]*\/[\w.-]+$/;
const title = (b: Band) => BANDS.find((x) => x.band === b)!.title, day = (at: string) => at.slice(0, 10);
const table = (head: string[], rows: (string | number)[][], right = 1) => [`| ${head.join(" | ")} |`, `| ${head.map((_, i) => (i >= right ? "---:" : "---")).join(" | ")} |`, ...rows.map((r) => `| ${r.join(" | ")} |`)];

/** What is open, fixed or unclear. What isn't watched any more is in none of them, and neither is what a person said is no problem. */
const sorted = (h: History) => {
  const watched = Object.entries(h.problems).filter(([, p]) => p.how !== "unwatched"), all = watched.filter(([, p]) => !p.hidden);
  return { all, open: all.filter(([, p]) => !p.gone), out: watched.filter(([, p]) => p.hidden), fixed: all.filter(([, p]) => p.how === "fixed"), unclear: all.filter(([, p]) => p.how === "unclear") };
};
type Entry = ReturnType<typeof sorted>["all"][number];
const count = (of: Entry[]): Count => Object.fromEntries(KINDS.flatMap(([k]) => { const mine = of.filter(([, p]) => p.kind === k); return mine.length ? [[k, Object.fromEntries(BANDS.flatMap((b) => { const n = mine.filter(([, p]) => p.level === b.band).length; return n ? [[b.band, n]] : []; }))]] : []; }));

export function partOf(h: History): Part {
  const s = sorted(h), later = s.all.filter(([, p]) => p.first !== h.since), at = (of: string[], m: string) => of.filter((x) => x.startsWith(m)).length, found = s.all.map(([, p]) => p.first), fixed = s.fixed.map(([, p]) => p.gone!);
  const months = [...new Set([...found, ...fixed].map((x) => x.slice(0, 7)))].sort();
  return { format: 2, since: day(h.since), ...(h.checked ? { checked: h.checked.at.slice(0, 16) } : {}), open: count(s.open), fixed: count(s.fixed), unclear: count(s.unclear), ...(s.out.length ? { out: s.out.length } : {}), pulls: s.fixed.filter(([k]) => fixedBy(h, k)).length, start: s.all.length - later.length, months: Object.fromEntries(months.map((m) => [m, { found: at(found, m), fixed: at(fixed, m) }])) };
}

/** Another computer's file. It came from the network, so only numbers in known places are taken from it. */
export function readPart(text: string): Part | undefined {
  let j: unknown;
  try { j = JSON.parse(text); } catch { return undefined; }
  if (!isObject(j) || j.format !== 2 || typeof j.since !== "string" || !/^\d{4}-\d\d-\d\d$/.test(j.since)) return undefined;
  const n = (x: unknown) => (typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : 0), o = (x: unknown): Record<string, unknown> => (isObject(x) ? x : {});
  const counts = (x: unknown): Count => Object.fromEntries(KINDS.map(([k]) => [k, Object.fromEntries(BANDS.map((b) => [b.band, n(o(o(x)[k])[b.band])]))]));
  // Before 0.22.0, what was hidden had a table of its own.
  const out = n(j.out) + Object.values(counts(j.hidden)).flatMap((x) => Object.values(x)).reduce((a, b) => a + b, 0);
  return { format: 2, since: j.since, ...(typeof j.checked === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(j.checked) && !Number.isNaN(Date.parse(`${j.checked}Z`)) ? { checked: j.checked } : {}), open: counts(j.open), fixed: counts(j.fixed), unclear: counts(j.unclear), ...(out ? { out } : {}), pulls: n(j.pulls), start: n(j.start), months: Object.fromEntries(Object.entries(o(j.months)).filter(([m]) => /^\d{4}-\d\d$/.test(m)).map(([m, x]) => [m, { found: n(o(x).found), fixed: n(o(x).fixed) }])) };
}

/** Never 100% while something is left, and never 0% once something is fixed. */
const share = (fixed: number, found: number) => (!found ? 0 : fixed === found ? 100 : Math.min(99, Math.max(fixed ? 1 : 0, Math.round((100 * fixed) / found))));
const bar = (percent: number) => { const n = percent === 100 ? 10 : Math.min(9, Math.max(percent ? 1 : 0, Math.round(percent / 10))); return `\`${"█".repeat(n)}${"░".repeat(10 - n)}\`&nbsp;${percent}%`; };
const headline = (found: number, fixed: number, open: number, unclear: number) => `${found} found, ${fixed} fixed (${share(fixed, found)}%), ${open} open${unclear ? `, ${unclear} unclear` : ""}`;
/** What a category means, for a reader who doesn't know Watch. */
const MEANS: Record<Kind, string> = {
  package: "Code from others, in a version with a known security problem",
  key: "Passwords and keys in code, chats or settings, and files that anyone could open",
  code: "Places in our own code that a stranger might misuse",
  web: "Missing protections on websites, and open settings in cloud accounts",
  old: "Packages, AI models and services that are no longer supported, or stop soon",
  setup: "Plugins, skills and tools that Claude uses",
};
/** "30 December 2026, 2:24 PM PST". Put together from its parts, because a date in English has them in another order in each country. */
export function when(at: string, timeZone?: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short" }).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${p.dayPeriod} ${p.timeZoneName}`;
}
/** The page without the line that shows the time. The same check reads differently in another time zone, and that is no reason to write it again. */
const timeless = (page: string) => page.replace(/^Last updated: .*$/m, "");
/** The front page of the repository: overall numbers, and nothing that says where a problem is. Times are in this computer's time zone, unless another is given. */
export function logPage(parts: Part[], timeZone?: string): string {
  const STATES = ["open", "fixed", "unclear"] as const, sum = (of: (p: Part) => number | undefined) => parts.reduce((n, p) => n + (of(p) ?? 0), 0);
  const tally = (kinds: Kind[], bands: Band[]) => { const [open, fixed, unclear] = STATES.map((s) => sum((p) => kinds.reduce((n, k) => n + bands.reduce((m, b) => m + (p[s][k]?.[b] ?? 0), 0), 0))); return { open, fixed, unclear, found: open + fixed + unclear }; };
  const every = KINDS.map(([k]) => k), levels = BANDS.map((b) => b.band), all = tally(every, levels), pulls = sum((p) => p.pulls), first = sum((p) => p.start), other = all.unclear > 0, left = sum((p) => p.out);
  // Found is always the sum of the columns after it.
  const line = (name: string, t: typeof all) => [name, t.found, t.fixed, t.open, ...(other ? [t.unclear] : []), bar(share(t.fixed, t.found))], shares = (name: string, rows: { name: string; t: typeof all }[]) => {
    const some = rows.filter((r) => r.t.found), head = [name, "Found", "Fixed", "Open", ...(other ? ["Unclear"] : []), "Share fixed"];
    return [`| ${head.join(" | ")} |`, `| --- | ${head.slice(1, -1).map(() => "---:").join(" | ")} | :--- |`, ...[...some.map((r) => line(r.name, r.t)), ...(some.length > 1 ? [line("**All**", all)] : [])].map((r) => `| ${r.join(" | ")} |`)];
  };
  const checks = parts.flatMap((p) => (p.checked ? [`${p.checked}Z`] : [])).sort().reverse(), times = checks.map((c) => when(c, timeZone)), since = parts.map((p) => p.since).sort()[0];
  const more = [...(all.unclear ? [`${all.unclear} of them went away without a clear fix and ${all.unclear === 1 ? "isn't" : "aren't"} counted as fixed.`] : [])];
  // The exact times of the checks are in a comment. So a new check always changes the page, and a move to another time zone doesn't.
  const out = [MARK, ...(checks.length ? [`<!-- Checked: ${checks.join(" ")} -->`] : []), "# MaxWatch log", "", "## Total numbers", "", ...table(["Found", "Fixed", "Open"], [[all.found, all.found ? `${all.fixed} (${share(all.fixed, all.found)}%)` : 0, all.open]], 0)];
  out.push("", [...more, ...(since ? [`Counted since ${when(`${since}T00:00Z`, "UTC").split(",")[0]}.`] : [])].join(" "));
  if (left) out.push("", `Left out of all numbers: ${left} that a person looked at and said ${left === 1 ? "is" : "are"} no problem. ${left === 1 ? "It counts" : "One counts"} again if something about it changes.`);
  if (times.length) out.push("", `Last updated: ${times[0]}${times.length > 1 ? `. Last checks of the other computers: ${times.slice(1).join("; ")}` : ""}`);
  const about = [...(pulls ? ["", `${pulls} of ${all.fixed} fixes came from pull requests that Watch prepared.`] : []), ...(parts.length > 1 ? ["", `The numbers of ${parts.length} computers together. A project that is on more than one of them counts each time.`] : [])];
  if (!all.found) return [...out, ...about, "", "Nothing was found yet."].join("\n") + "\n";
  out.push("", "## By category", "", ...shares("Category", KINDS.map(([k, t]) => ({ name: `**${t}**<br>${MEANS[k]}`, t: tally([k], levels) })).sort((a, b) => b.t.found - a.t.found)));
  if (other) out.push("", "Unclear: gone without a clear fix.");
  out.push("", "## By level", "", "How soon to look at a problem.", "", ...shares("Level", BANDS.map((b) => ({ name: b.title, t: tally(every, [b.band]) }))));
  out.push(...about);
  const months = [...new Set(parts.flatMap((p) => Object.keys(p.months)))].sort().reverse();
  out.push("", "## By month", "", ...table(["Month", "Found", "Fixed"], [...months.map((m) => [m, sum((p) => p.months[m]?.found), sum((p) => p.months[m]?.fixed)])]));
  const notes = [...(first ? [`The first check found ${first} of them.`] : []), ...(months.some((m) => sum((p) => p.months[m]?.fixed) > sum((p) => p.months[m]?.found)) ? ["A month can have more fixed than found, because problems found earlier were fixed in it."] : [])];
  if (notes.length) out.push("", notes.join(" "));
  out.push("", "---", "", "This page holds overall numbers only. Where a problem is stays on the computer that found it.", "", "A level isn't proof that something can be attacked, and a short list doesn't mean safe. Several old versions of one package in a project count as one problem, so the numbers can be lower than in Watch's report.");
  return out.join("\n") + "\n";
}

/** What is behind the numbers, by project. Printed on this computer, and never sent. */
export function details(h: History): string {
  const s = sorted(h), what = (p: Problem) => `${quote(p.project, 80)}: ${quote([p.what, ...(p.versions ? [p.versions.join(", ")] : [])].join(" "), 140)}`;
  const open = [...s.open].sort(([, a], [, b]) => b.score - a.score || a.project.localeCompare(b.project) || a.what.localeCompare(b.what)), fixed = [...s.fixed].sort(([, a], [, b]) => b.gone!.localeCompare(a.gone!) || b.score - a.score || a.project.localeCompare(b.project));
  return [`${headline(s.all.length, fixed.length, open.length, s.unclear.length)} since ${day(h.since)}. This list stays on your computer.`, "", "Open", ...(open.length ? open.map(([, p]) => `  ${title(p.level)} ${Math.round(p.score)}  ${what(p)}, since ${day(p.first)}`) : ["  Nothing"]), "", "Fixed", ...(fixed.length ? fixed.map(([k, p]) => { const pull = fixedBy(h, k); return `  ${day(p.gone!)}  ${title(p.level)}  ${what(p)}${pull ? `, by ${pull.url}${pull.alone ? " (automatic)" : ""}` : ""}`; }) : ["  Nothing yet"]), ...(s.out.length ? ["", "No problem, as a person said, so in none of these numbers", ...s.out.map(([, p]) => `  ${title(p.level)}  ${what(p)}`)] : [])].join("\n") + "\n";
}

// ---- The totals

/** Fixed problems only: how many are still open is nobody else's business. */
export function totals(h: History): string {
  const fixed = Object.entries(h.problems).filter(([, p]) => p.how === "fixed" && !p.hidden), pulls = fixed.filter(([k]) => fixedBy(h, k)).length, last = fixed.map(([, p]) => p.gone!).sort().at(-1);
  if (!fixed.length) return "Nothing that Watch found has been fixed yet.\n";
  const rows = KINDS.map(([k, t]) => ({ t, of: fixed.filter(([, p]) => p.kind === k) })).filter((x) => x.of.length), counts = (of: typeof fixed) => BANDS.map((b) => of.filter(([, p]) => p.level === b.band).length);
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
  if (out.trim().split("\n").pop() !== "true") return `${repo} is not private. The log says how many problems aren't fixed yet, so Watch doesn't write it there.`;
  const front = get(go, repo, "README.md");
  return front && ![MARK, OLD_MARK].some((m) => front.text.startsWith(m)) ? `${repo} already has a README that isn't Watch's. Use an empty repository, so that nothing of yours is replaced.` : null;
}

/** Whether the last check hasn't reached the private log: writing it failed, or was cut off. Not in the first ten minutes, because another session may be at it. */
export function logWaits(now = Date.now()): boolean {
  const h = loadHistory(), old = (at: string) => now - Date.parse(at) > 6e5;
  if (!loadConfig().log || !h?.checked) return false;
  return h.sent?.ok ? h.sent.at < h.checked.at && old(h.checked.at) : old(h.sent?.at ?? h.checked.at);
}
/** Brings the private log up to date. Returns what happened, or undefined when it is off. */
export function sendLog(go: Run): string | undefined {
  const cfg = loadConfig(), had = loadHistory();
  if (!cfg.log || !had) return undefined;
  // The file's name says nothing about the computer.
  const { repo, name } = cfg.log, save = saveSettled(had, go), h = save({ code: had.code ?? randomBytes(4).toString("hex") }), done = (ok: boolean, say: string) => { save({ sent: { at: new Date().toISOString(), ok, say } }); return say; };
  try {
    const no = unsafe(go, repo);
    if (no) return done(false, `The private log was not updated. ${no}`);
    const own = `${h.code}.json`, mine = partOf(h), list = (api(go, [`repos/${repo}/contents/computers`, "--jq", ".[].name"]) ?? "").split("\n").filter((n) => /^[\w.-]+\.json$/.test(n) && n !== own), parts = [mine], left: string[] = [], old: { path: string; sha: string }[] = [];
    for (const x of list) {
      const path = `computers/${x}`, there = get(go, repo, path), p = readPart(there?.text ?? "");
      if (p) parts.push(p);
      // This computer's file from before 0.18.0, which has names in it.
      else if (there && x === `${name}.json` && named(there.text)) old.push({ path, sha: there.sha });
      else left.push(x);
    }
    let wrote = false;
    for (const [path, now] of [[`computers/${own}`, JSON.stringify(mine, null, 1) + "\n"], ["README.md", logPage(parts)]]) {
      const was = get(go, repo, path);
      if (was && timeless(was.text) === timeless(now)) continue;
      api(go, ["--method", "PUT", `repos/${repo}/contents/${path}`, "--input", "-", "--silent"], JSON.stringify({ message: MESSAGE, content: Buffer.from(now).toString("base64"), ...(was ? { sha: was.sha } : {}) })) ?? stop(`Watch may not write to ${repo}.`);
      wrote = true;
    }
    for (const { path, sha } of old) { api(go, ["--method", "DELETE", `repos/${repo}/contents/${path}`, "--input", "-", "--silent"], JSON.stringify({ message: MESSAGE, sha })) ?? stop(`Watch may not delete ${path} in ${repo}.`); wrote = true; }
    return done(true, [`${wrote ? "Updated the private log" : "The private log is up to date"}: https://github.com/${repo}`, ...(old.length ? ["It holds overall numbers only from now on. Names from before are still in the repository's git history."] : []), ...(left.length ? [`Not counted, and maybe with names in it: ${left.map((x) => `computers/${x}`).join(", ")}. Update Watch on that computer, or delete the file.`] : [])].join(" "));
  } catch (e) { if (!(e instanceof Stop)) throw e; return done(false, `The private log was not updated. ${e.message}`); }
}
const MESSAGE = "Update the Watch log";
/** Whether an older Watch wrote it. */
const named = (text: string) => { try { const j: unknown = JSON.parse(text); return isObject(j) && typeof j.computer === "string" && Array.isArray(j.problems); } catch { return false; } };

export const logName = () => slug(hostname().replace(/\.(?:local|lan|home)$/, "")) || "computer";
