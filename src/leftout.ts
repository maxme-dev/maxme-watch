// What isn't a problem. Only a person says so: in a form (forms.ts), or in a list that the project keeps in its own files. Watch never decides it.
import { marker } from "./computer.js";
import { sourceText, type Repo } from "./repos.js";
import type { Finding, Match } from "./types.js";
import { isObject, quote } from "./util.js";

/** Findings about places in files. Hiding one remembers each place, so a new one is shown again. */
const PLACED = /^(?:model|html|cross|record|front|login|secret|database|env|route):/;
/** For a package, the places are the projects that use it. */
const PACKAGE = /^(?:security|deprecated):/;
/** Whether hiding it needs its places. A report from before 0.22.0 has none. */
export const needsPlaces = (f: Finding) => !f.places && ((PLACED.test(f.id) && Boolean(f.matches?.length)) || (PACKAGE.test(f.id) && Boolean(f.scopes?.length)));
/** Where the lines below say what is done, a change in them counts too. */
const WIDE = /^(?:html|cross|record|login|database):/;

/** Gives each place in a finding a code made from its file and its text. A place that only moved keeps its code. The codes say nothing about the text, which may hold a key. */
export function notePlaces(findings: Finding[], repos: Repo[]): void {
  const lines = new Map<Repo, Map<string, string[] | undefined>>();
  const read = (r: Repo, file: string) => { const had = lines.get(r) ?? new Map<string, string[] | undefined>(); lines.set(r, had); if (!had.has(file)) had.set(file, sourceText(r, file)?.split("\n")); return had.get(file); };
  let mark: ((value: string) => string) | undefined;
  for (const f of findings) {
    if (!needsPlaces(f) || f.outcome === "ignore" || f.outcome === "unknown") continue;
    const say = (mark ??= marker());
    // One that only tests and tools used is another matter once the app itself uses it.
    if (!f.matches?.length) { f.places = f.scopes!.map((s) => say(`${s}\0${f.advisory?.dev ? "dev" : ""}`)).sort(); continue; }
    const mine = repos.filter((r) => f.id.includes(`:${r.path}:`));
    f.places = f.matches.map((m) => {
      const body = (mine.length ? mine : repos.filter((r) => r.name === m.repo)).map((r) => read(r, m.file)).find((x) => x);
      const text = !body ? "" : /^(?:env|route):/.test(f.id) ? body : body.slice(m.line - 1, m.line - 1 + (WIDE.test(f.id) ? 4 : 1));
      return say(`${m.repo}\0${m.file}\0${(text || []).map((l) => l.trim()).join("\n")}`);
    }).sort();
  }
}

export const LIST = ".maxwatch.json";
interface Entry { what: string; file: string; places: number; why: string }

/** The list of a project, as it is on GitHub's main branch when the project is read from there. */
function listOf(repo: Repo): { entries: Entry[]; bad?: string } {
  const entries: Entry[] = [];
  for (const at of new Set(["", ...(repo.parts ?? []).map((p) => p.at)])) {
    const file = at ? `${at}/${LIST}` : LIST, body = repo.files.includes(file) ? sourceText(repo, file) : undefined;
    if (body === undefined) continue;
    let j: unknown;
    try { j = JSON.parse(body); } catch { return { entries: [], bad: `${file} could not be read` }; }
    if (!isObject(j) || !Array.isArray(j.not_a_problem)) return { entries: [], bad: `${file} has no list called not_a_problem` };
    for (const [i, x] of j.not_a_problem.entries()) {
      const places = isObject(x) ? x.places ?? 1 : 0;
      if (!isObject(x) || typeof x.what !== "string" || typeof x.file !== "string" || typeof x.why !== "string" || !x.why.trim() || !Number.isSafeInteger(places) || Number(places) < 1) return { entries: [], bad: `entry ${i + 1} in ${file} needs "what", "file" and "why"` };
      entries.push({ what: x.what, file: at ? `${at}/${x.file}` : x.file, places: Number(places), why: x.why });
    }
  }
  return { entries };
}

/** The name of a finding in a list: its kind and what was found, without the project's folder. */
export function nameOf(f: Finding, repo: Pick<Repo, "path">): string {
  return f.id.startsWith("model:") ? f.id : f.id.startsWith("secret:") ? `secret:${f.id.slice(f.id.lastIndexOf(":") + 1)}` : f.id.replace(`:${repo.path}:`, ":");
}
/** A key that can be told by its shape, and an .env file that git shares, are for a person to look at. A list can't leave them out. */
const listable = (f: Finding) => PLACED.test(f.id) && !f.id.startsWith("env:") && !(f.id.startsWith("secret:") && f.confidence === "high") && f.outcome !== "ignore" && f.outcome !== "unknown";

/** Takes out what the projects' own lists name exactly: this kind, in this file, at no more places than they say. Such a finding stays, marked with `left`, so that the report and the history can say so. */
export function byList(findings: Finding[], repos: Repo[]): { findings: Finding[]; notes: string[] } {
  const lists = repos.map((repo) => ({ repo, ...listOf(repo) })), out: Finding[] = [];
  const whyOf = (f: Finding, list: (typeof lists)[number]): string | undefined => {
    const here = f.matches!.filter((m) => m.repo === list.repo.name), name = nameOf(f, list.repo), why = new Set<string>();
    // A model that only a test names is no finding, so a list needn't name the test.
    const need = f.id.startsWith("model:") ? here.filter((m) => m.kind !== "test") : here;
    for (const file of new Set(need.map((m) => m.file))) {
      const e = list.entries.find((x) => x.what === name && x.file === file);
      if (!e || need.filter((m) => m.file === file).length > e.places) return undefined;
      why.add(quote(e.why, 200));
    }
    return why.size ? [...why].join(". ") : undefined;
  };
  for (const f of findings) {
    if (!listable(f) || !f.matches?.length) { out.push(f); continue; }
    const mine = lists.filter((l) => l.entries.length && f.matches!.some((m) => m.repo === l.repo.name) && (f.id.startsWith("model:") || f.id.includes(`:${l.repo.path}:`)));
    const said = mine.flatMap((l) => { const why = whyOf(f, l); return why ? [{ name: l.repo.name, why }] : []; }), rest = f.matches.filter((m) => !said.some((s) => s.name === m.repo));
    if (!said.length) { out.push(f); continue; }
    // One model can be in several projects. A list speaks only for its own.
    const whole = !rest.some((m) => m.kind !== "test"), part = (ms: Match[], left?: string): Finding => ({ ...f, matches: ms, ...(left ? { left } : {}) });
    if (whole) out.push(part(f.matches, said.map((s) => s.why).join(". ")));
    else out.push(part(rest), ...said.map((s) => part(f.matches!.filter((m) => m.repo === s.name), s.why)));
  }
  return { findings: out, notes: lists.flatMap((l) => (l.bad ? [`In ${quote(l.repo.name, 80)}, ${quote(l.bad, 160)}, so nothing is left out because of it.`] : [])) };
}

/** What is left out of a check's results, for the report on this computer. */
export interface Left { item: string; where: string; why: string; /** Whose word it is: yours, or the project's list. */ by: "you" | "list" }
export const leftOf = (f: Finding): Left => {
  const files = [...new Set((f.matches ?? []).map((m) => `${m.repo}/${m.file}`))], n = files.length - 3;
  return { item: quote(f.item, 120), where: files.length ? `${files.slice(0, 3).map((x) => quote(x, 160)).join(", ")}${n > 0 ? `, and ${n} more` : ""}` : (f.scopes ?? []).slice(0, 4).map((x) => quote(x, 80)).join(", "), why: f.left ?? "you said so", by: f.left ? "list" : "you" };
};
/** One line each, for the report. */
export const sayLeft = (l: Left) => `${l.item}${l.where ? ` (${l.where})` : ""}: ${l.by === "you" ? "you said that it isn't a problem" : `the project's list says why: ${l.why}`}`;
