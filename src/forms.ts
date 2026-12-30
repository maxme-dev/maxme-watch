// Asks the user in a form in Claude Code. The answer comes straight from Claude Code, so it never passes through Claude.
import { unfit } from "./auto.js";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { accept, applyPlugin, drop, hideFinding, pick, type Run } from "./approve.js";
import { cloudName } from "./cloud.js";
import { run } from "./fix.js";
import { loadHistory } from "./history.js";
import { logName, sendLog, unsafe } from "./log.js";
import { brief, describe } from "./report.js";
import { loadConfig, loadScan, saveConfig } from "./state.js";
import type { Finding } from "./types.js";
import { quote, tilde } from "./util.js";

export interface Choice { type: "string"; title: string; enum: string[]; default?: string }
/** Shows one form. Null when it was declined or closed, or nobody is there to answer. */
export type Ask = (message: string, fields: Record<string, Choice>) => Promise<Record<string, string> | null>;

const LIMIT = 3500, PER_FORM = 10;
export const LATER = "Decide later", INSTALL = "Install this update", ACCEPT = "Accept what is there now", HIDE = "Hide until it changes", SNOOZE = "Hide for 14 days";
export const ONE_BY_ONE = "Choose one by one";
const NOTHING = "Nothing", READ_ON = "Read on", STOP = "Stop here";
const choice = (title: string, options: string[]): Choice => ({ type: "string", title, enum: options, default: options[0] });
/** Without a default, so that a form nobody touched can't look like an answer. */
const must = (title: string, options: string[]): Choice => ({ type: "string", title, enum: options });

/** The terminal version of Claude Code 2.1.358 cuts the text after a few lines. Nobody should approve what they can't see. */
export class CutOff extends Error {}
export const showsWhole = (message: string, terminal: boolean) => !terminal || message.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 76)), 0) <= 3;
/** Not known counts as the terminal. */
export const inTerminalVersion = (env = process.env) => (env.CLAUDE_CODE_ENTRYPOINT ?? "cli") === "cli";

export const line = (args: string) => `node "${resolve(process.argv[1] ?? "watch.mjs")}" ${args}`.trimEnd();
export const canApprove = (f: Finding) => f.outcome !== "ignore" && Boolean(f.plugin || f.baselineKeys);

const many = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
/** Kinds that get one answer together. What can run or act by itself is a kind of its own; very new versions are never accepted together. */
const looksRisky = (f: Finding) => canApprove(f) && Boolean(f.new_behaviour?.some((d) => d.strong));
const KINDS: { title: string; has: (f: Finding) => boolean; all: ((n: number) => string) | null }[] = [
  { title: "Look at the scripts first", has: looksRisky, all: null },
  { title: "Can run or act by themselves", has: (f) => !f.plugin && canApprove(f) && Boolean(f.new_powers?.some((p) => ["hook", "script", "permission"].includes(p.type) || (p.type === "network" && f.baselineKeys?.some((k) => k.startsWith("settings:"))))), all: (n) => `Accept ${n === 1 ? "it" : `all ${n}`}` },
  { title: "MCP servers", has: (f) => !f.plugin && canApprove(f) && Boolean(f.new_powers?.some((p) => p.type === "mcp")), all: (n) => `Accept ${n === 1 ? "it" : `all ${n}`}` },
  { title: "Other changes", has: (f) => !f.plugin && canApprove(f), all: (n) => `Accept ${n === 1 ? "it" : `all ${n}`}` },
  { title: "Updates", has: (f) => canApprove(f) && f.outcome !== "wait", all: (n) => `Install ${many(n, "update")}` },
  { title: "Very new versions", has: (f) => canApprove(f), all: null },
  { title: "Watch can't change these itself", has: () => true, all: null },
];

interface Item { n: number; f: Finding; text: string }

/** Items that fit in one form together, in order. */
export function group(items: Item[], limit = LIMIT, most = PER_FORM): Item[][] {
  const out: Item[][] = [];
  let size = 0;
  for (const i of items) {
    if (!out.length || out.at(-1)!.length === most || size + i.text.length + 2 > limit) { out.push([]); size = 0; }
    out.at(-1)!.push(i); size += i.text.length + 2;
  }
  return out;
}

function parts(text: string, limit = LIMIT): string[] {
  const out: string[] = [];
  for (let rest = text; rest; ) {
    const at = rest.length > limit ? Math.max(rest.lastIndexOf("\n", limit), rest.lastIndexOf("; ", limit)) : -1, cut = rest.length <= limit ? rest.length : at > limit / 2 ? at + 1 : limit;
    out.push(rest.slice(0, cut)); rest = rest.slice(cut);
  }
  return out;
}

const about = (f: Finding, n: number) => describe(f, n, true).replaceAll("**", "") + (f.plugin && f.outcome === "wait" ? `\n   - This version is less than ${loadConfig().waitDays} days old. Waiting gives others time to find problems` : "") + (canApprove(f) ? "" : "\n   - Watch can't make this change itself. /maxme-watch:fix with its number can prepare it");
const options = (f: Finding) => [...(f.plugin ? [INSTALL] : f.baselineKeys ? [ACCEPT] : []), HIDE, SNOOZE, LATER];

/** Claude Code's own command. What it prints is kept, because this program's output belongs to the protocol. */
export function quietly(said: string[]): Run {
  return (args, cwd) => {
    const r = spawnSync("claude", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 300_000, shell: process.platform === "win32" });
    if (r.status !== 0) said.push(r.error ? `Could not run claude: ${quote(r.error.message, 200)}` : quote(r.stderr || r.stdout, 300));
    return r.status === 0;
  };
}

export async function approveInForms(args: string[], ask: Ask, install = applyPlugin, take: (f: Finding) => Promise<string | null> = accept): Promise<string> {
  const scan = loadScan(), numbers = args.length ? [...new Set(args)] : (scan?.findings ?? []).flatMap((f, i) => (canApprove(f) ? [String(i + 1)] : []));
  if (!args.length && scan && !numbers.length) return "Nothing in the last check waits for your approval.";
  const items = (numbers.length ? pick(scan, numbers) : pick(scan, [])).map((f, i) => ({ n: Number(numbers[i]), f, text: about(f, Number(numbers[i])) }));
  const said: string[] = [], missing: number[] = [];
  let done = 0, left = items.length, closed = false;
  const act = async ({ n, f }: Item, a: string | undefined) => {
    if (a === LATER) return;
    if (a === undefined) { missing.push(n); return; }
    if (!options(f).includes(a)) { said.push(`${n}. ${quote(f.item, 100)}: not done. The form sent an answer that Watch doesn't know. Please report this.`); return; }
    if (a === HIDE || a === SNOOZE) { said.push(`${n}. ${hideFinding(f, a === HIDE ? 0 : 14)}`); left--; done++; return; }
    const why: string[] = [];
    let ok = false;
    try {
      if (a === INSTALL) ok = await install(f, quietly(why), (s) => { if (!s.endsWith("…")) why.push(s); });
      else { const no = await take(f); if (no) why.push(no); ok = !no; }
    } catch (e) { why.push((e as Error).message); }
    said.push(`${n}. ${quote(f.item, 100)}: ${ok ? (a === INSTALL ? "updated. Restart Claude Code, or run /reload-plugins, to load it." : "accepted.") : `not done. ${why.join(" ")}`}`);
    if (ok) { drop(f); left--; done++; }
  };
  /** A long text comes in parts, and the question with the last one. */
  const show = async (text: string, fields: Record<string, Choice>) => {
    const all = parts(text);
    for (const [p, part] of all.slice(0, -1).entries()) if ((await ask(`${part}\n\n(Part ${p + 1} of ${all.length})`, { go: choice("Next", [READ_ON, STOP]) }))?.go !== READ_ON) return null;
    return ask(all.at(-1)!, fields);
  };

  let single = items;
  if (items.length > 1) {
    const kinds = KINDS.map((k) => ({ ...k, items: [] as Item[] }));
    for (const i of items) kinds.find((k) => k.has(i.f))!.items.push(i);
    const some = kinds.filter((k) => k.items.length);
    const a = await show(`Pick a choice in each list, then submit. "${ONE_BY_ONE}" shows everything about each finding.\n\n${some.map((k) => `${k.title}:\n${k.items.map((i) => brief(i.f, i.n)).join("\n")}`).join("\n\n")}`,
      Object.fromEntries(some.map((k, x) => [`k${x + 1}`, must(`${k.title}: ${k.items.map((i) => i.n).join(", ")}`, [...(k.all ? [k.all(k.items.length)] : []), ONE_BY_ONE, LATER])])));
    single = [];
    if (!a) closed = true;
    else for (const [x, k] of some.entries()) {
      const chose = a[`k${x + 1}`];
      if (chose === ONE_BY_ONE) single.push(...k.items);
      else for (const i of k.items) await act(i, k.all && chose === k.all(k.items.length) ? (i.f.plugin ? INSTALL : ACCEPT) : chose);
    }
  }
  const groups = group(single);
  for (const [g, some] of groups.entries()) {
    const a = await show(`${groups.length > 1 ? `Form ${g + 1} of ${groups.length}. ` : ""}Pick a choice in each list, then submit.\n\n${some.map((i) => i.text).join("\n\n")}`, Object.fromEntries(some.map((i) => [`f${i.n}`, must(`${i.n}. ${quote(i.f.item, 60)}`, options(i.f))])));
    if (!a) { closed = true; break; }
    for (const i of some) await act(i, a[`f${i.n}`]);
  }
  if (missing.length) said.push(`Nothing changed for ${missing.join(", ")}, because no choice came back. Pick one in each list before you submit. If you did, it was lost: please report this.`);
  if (!said.length && !closed) return `Nothing was approved: you chose "${LATER}" everywhere. To go on: /maxme-watch:approve`;
  if (!said.length) return `Nothing was changed, because the form was closed. If you didn't see a form, paste this line in a terminal instead:\n${line(`approve ${numbers.join(" ")}`)}`;
  return [`${done} done, ${left} left.${left ? " To go on: /maxme-watch:approve" : ""}`, ...said].join("\n");
}

/** Turns off or stops watching one thing. */
export async function stopInForm(ask: Ask): Promise<string> {
  const c = loadConfig();
  const all = new Map<string, () => void>([
    ...(c.daily ? [["The daily check", () => { c.daily = false; }] as const] : []),
    ...c.repos.map((r) => [`Project: ${tilde(r)}`, () => { c.repos = c.repos.filter((x) => x !== r); c.auto = c.auto?.filter((x) => x !== r); }] as const),
    ...(c.auto ?? []).map((r) => [`Automatic pull requests: ${tilde(r)}`, () => { c.auto = c.auto!.filter((x) => x !== r); }] as const),
    ...(c.log ? [[`The private log: ${c.log.repo}`, () => { delete c.log; }] as const] : []),
    ...c.sites.map((s) => [`Website: ${s}`, () => { c.sites = c.sites.filter((x) => x !== s); }] as const),
    ...c.clouds.map((x) => [`Cloud: ${cloudName(x)} (${x.id})`, () => { c.clouds = c.clouds.filter((y) => y !== x); }] as const),
    ...c.vendors.map((v) => [`Changelog: ${v.name}`, () => { c.vendors = c.vendors.filter((x) => x.name !== v.name); }] as const),
    ...Object.keys(c.tools).map((t) => [`Tool: ${t}`, () => { delete c.tools[t]; }] as const),
  ]);
  if (!all.size) return "There is nothing to stop: the daily check is off, and you added nothing.";
  const a = await ask("What should Watch stop checking?", { what: choice("Stop", [NOTHING, ...all.keys()]) }), stop = all.get(a?.what ?? "");
  if (!stop) return a ? "Nothing was changed." : `Nothing was changed. If you didn't see a form, these do the same in a terminal:\n${line("daily off")}\n${line("remove <folder>")}`;
  stop();
  saveConfig(c);
  return `Stopped: ${a!.what}`;
}

/** Turns on automatic pull requests for one project. Only a person can, because Watch then installs and tests by itself. */
export async function autoInForm(ask: Ask, why: (project: string) => string | null = unfit): Promise<string> {
  const c = loadConfig(), off = c.repos.filter((r) => !(c.auto ?? []).includes(r)), not = off.flatMap((r) => { const w = why(r); return w ? [[r, w]] : []; }), all = new Map(off.filter((r) => !not.some(([x]) => x === r)).map((r) => [tilde(r), r]));
  const others = not.length ? `\nNot offered:\n${not.map(([r, w]) => `- ${tilde(r)}: ${w}`).join("\n")}` : "";
  if (!all.size) return not.length ? `There is no project where Watch can do this.${others}` : c.repos.length ? "Automatic pull requests are on for every project you watch. To turn them off: /maxme-watch:stop" : "No project is watched yet. Add one first: /maxme-watch:check <folder>";
  const a = await ask("In which project may Watch open pull requests by itself? It takes small package updates only, tests them on this computer in a copy of the project, and never merges.", { what: choice("Project", [NOTHING, ...all.keys()]) }), p = all.get(a?.what ?? "");
  if (!p) return a ? `Nothing was changed.${others}` : `Nothing was changed. If you didn't see a form, this does the same in a terminal:\n${line("fix auto on <folder>")}`;
  saveConfig({ ...c, auto: [...(c.auto ?? []), p] });
  return `Automatic pull requests are on for ${tilde(p)}. ${c.daily ? "The next daily check starts with it." : "The daily check is off, so they are only made when you ask Claude to run them after a check."} To turn them off: /maxme-watch:stop${others}`;
}

/** Turns on the private log. Only a person can, because it sends to GitHub how many problems are open. */
export async function logInForm(repo: string | undefined, ask: Ask, tools: { check?: (repo: string) => string | null; send?: () => string | undefined } = {}): Promise<string> {
  if (!repo) return "Which repository? Create an empty private one on GitHub, then type: /maxme-watch:approve log <owner/name>";
  const no = (tools.check ?? ((r) => unsafe(run, r)))(repo);
  if (no) return no;
  const yes = `Yes, to ${repo}`, a = await ask(`May Watch write its log to ${repo} after each check? It holds overall numbers only: how many problems are open and fixed, by type and level. No names of projects, packages or anything else. Everyone with access to it can read it.`, { what: choice("Private log", [NOTHING, yes]) });
  if (a?.what !== yes) return a ? "Nothing was changed." : `Nothing was changed. If you didn't see a form, this does the same in a terminal:\n${line(`log on ${repo}`)}`;
  const c = loadConfig();
  saveConfig({ ...c, log: { repo, name: c.log?.name ?? logName() } });
  return `The private log is on. ${loadHistory() ? (tools.send ?? (() => sendLog(run)))() : "It starts with the next check."} To turn it off: /maxme-watch:stop`;
}

/** Claude Code shows the answer under a heading that sounds like an error. */
export async function runForPerson(action: string, args: string, ask: Ask): Promise<string> {
  return `This is Watch's answer, not an error.\n${await answerFor(action, args, ask)}`;
}

async function answerFor(action: string, args: string, ask: Ask): Promise<string> {
  const numbers = args.split(/[\s,]+/).filter(Boolean);
  try { return action === "stop" ? await stopInForm(ask) : numbers[0] === "auto" ? await autoInForm(ask) : numbers[0] === "log" ? await logInForm(numbers[1], ask) : await approveInForms(numbers, ask); } catch (e) {
    if (!(e instanceof CutOff)) return (e as Error).message;
    return `The terminal version of Claude Code cuts off a form this long, so you weren't asked. The Claude app shows it whole. Here, paste this line in a terminal:\n${line(`approve ${numbers.length ? numbers.join(" ") : (loadScan()?.findings ?? []).flatMap((f, i) => (canApprove(f) ? [i + 1] : [])).join(" ")}`)}`;
  }
}
