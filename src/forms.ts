// Asks the user in a form in Claude Code. The answer comes straight from Claude Code, so it never passes through Claude.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { accept, applyPlugin, drop, hideFinding, pick, type Run } from "./approve.js";
import { cloudName } from "./cloud.js";
import { describe } from "./report.js";
import { loadConfig, loadScan, saveConfig } from "./state.js";
import type { Finding } from "./types.js";
import { quote, tilde } from "./util.js";

export interface Choice { type: "string"; title: string; enum: string[]; default: string }
/** Shows one form. Null when it was declined or closed, or nobody is there to answer. */
export type Ask = (message: string, fields: Record<string, Choice>) => Promise<Record<string, string> | null>;

const LIMIT = 3500, PER_FORM = 10;
export const LATER = "Decide later", INSTALL = "Install this update", ACCEPT = "Accept what is there now", HIDE = "Hide until it changes", SNOOZE = "Hide for 14 days";
export const ONE_BY_ONE = "Choose one by one below", LEAVE = "Leave this one out";
const NOTHING = "Nothing", READ_ON = "Read on", STOP = "Stop here";
const choice = (title: string, options: string[]): Choice => ({ type: "string", title, enum: options, default: options[0] });

/** The terminal version of Claude Code 2.1.358 cuts the text after a few lines. Nobody should approve what they can't see. */
export class CutOff extends Error {}
export const showsWhole = (message: string, terminal: boolean) => !terminal || message.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 76)), 0) <= 3;
/** Not known counts as the terminal. */
export const inTerminalVersion = (env = process.env) => (env.CLAUDE_CODE_ENTRYPOINT ?? "cli") === "cli";

export const line = (args: string) => `node "${resolve(process.argv[1] ?? "watch.mjs")}" ${args}`.trimEnd();
export const canApprove = (f: Finding) => f.outcome !== "ignore" && Boolean(f.plugin || f.baselineKeys);

const many = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
/** What the choice for a whole form covers. What can run or act by itself, and very new versions, always need a choice of their own. */
const ALONE = ["hook", "script", "permission"];
export const together = (some: Finding[]) => some.filter((f) => canApprove(f) && !f.new_powers?.some((p) => ALONE.includes(p.type)) && f.outcome !== "wait");
export function allLabel(some: Finding[]): string | null {
  const all = together(some), updates = all.filter((f) => f.plugin).length, powers = all.filter((f) => f.new_powers?.length).length;
  if (all.length < 2) return null;
  return [updates ? `Install ${many(updates, "update")}` : "", all.length > updates ? `${updates ? "accept" : "Accept"} ${many(all.length - updates, "change")}` : ""].filter(Boolean).join(" and ") + (powers ? `, ${powers} with new powers` : "");
}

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
const options = (f: Finding, inAll = false) => [LATER, ...(f.plugin ? [INSTALL] : f.baselineKeys ? [ACCEPT] : []), HIDE, SNOOZE, ...(inAll ? [LEAVE] : [])];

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
  const said: string[] = [];
  const missing: number[] = [];
  let done = 0, left = items.length, closed = false;
  const groups = group(items, LIMIT - 500); // room for the lines on top
  for (const [g, some] of groups.entries()) {
    const allOf = allLabel(some.map((i) => i.f)), inAll = allOf ? together(some.map((i) => i.f)) : [], alone = allOf ? some.filter((i) => canApprove(i.f) && !inAll.includes(i.f)).map((i) => i.n) : [];
    const how = allOf ? `The first list covers ${some.filter((i) => inAll.includes(i.f)).map((i) => i.n).join(", ")}. To keep one of them out of it, pick "${LEAVE}" for that one.${alone.length ? ` Not covered, because of new hooks, scripts or permissions, or a very new version: ${alone.join(", ")}. Choose for them one by one.` : ""}` : "Choose, then submit.";
    const head = `${groups.length > 1 ? `Form ${g + 1} of ${groups.length}. ` : ""}${how} What stays at "${LATER}" doesn't change.\n\n`, all = parts(head + some.map((i) => i.text).join("\n\n"));
    let answers: Record<string, string> | null = {};
    for (const [p, part] of all.slice(0, -1).entries()) {
      if ((await ask(`${part}\n\n(Part ${p + 1} of ${all.length})`, { go: choice("Next", [READ_ON, STOP]) }))?.go !== READ_ON) { answers = null; break; }
    }
    answers &&= await ask(all.at(-1)!, {
      ...(allOf ? { all: choice(`${inAll.length} together`, [ONE_BY_ONE, allOf]) } : {}),
      ...Object.fromEntries(some.map((i) => [`f${i.n}`, choice(`${i.n}. ${quote(i.f.item, 60)}`, options(i.f, inAll.includes(i.f)))])),
    });
    if (!answers) { closed = true; break; }
    for (const { n, f } of some) {
      const own = answers[`f${n}`];
      // The choice for all counts only where the finding's own list came back untouched, so a lost "leave out" approves nothing.
      const a = own === LATER && allOf && answers.all === allOf && inAll.includes(f) ? (f.plugin ? INSTALL : ACCEPT) : own;
      if (a === LATER || (a === LEAVE && inAll.includes(f))) continue;
      if (a === undefined) { missing.push(n); continue; }
      if (!options(f).includes(a)) { said.push(`${n}. ${quote(f.item, 100)}: not done. The form sent an answer that Watch doesn't know. Please report this.`); continue; }
      if (a === HIDE || a === SNOOZE) { said.push(`${n}. ${hideFinding(f, a === HIDE ? 0 : 14)}`); left--; done++; continue; }
      const why: string[] = [];
      let ok = false;
      try {
        if (a === INSTALL) ok = await install(f, quietly(why), (s) => { if (!s.endsWith("…")) why.push(s); });
        else { const no = await take(f); if (no) why.push(no); ok = !no; }
      } catch (e) { why.push((e as Error).message); }
      said.push(`${n}. ${quote(f.item, 100)}: ${ok ? (a === INSTALL ? "updated. Restart Claude Code, or run /reload-plugins, to load it." : "accepted.") : `not done. ${why.join(" ")}`}`);
      if (ok) { drop(f); left--; done++; }
    }
  }
  // An app may leave out what the person didn't touch, so this alone isn't called an error.
  if (missing.length) said.push(`No answer came back for ${missing.join(", ")}, so nothing changed there. If you did choose something for them, it was lost: please report this.`);
  if (!said.length && !closed) return `Nothing was approved: no list was changed to install, accept or hide. To approve, type /maxme-watch:approve again, pick a choice in the lists, then submit.`;
  if (!said.length) return `Nothing was changed, because the form was closed. If you didn't see a form, paste this line in a terminal instead:\n${line(`approve ${numbers.join(" ")}`)}`;
  return [...said, `${done} done, ${left} left.${left ? " To go on: /maxme-watch:approve" : ""}`].join("\n");
}

/** Turns off or stops watching one thing. */
export async function stopInForm(ask: Ask): Promise<string> {
  const c = loadConfig();
  const all = new Map<string, () => void>([
    ...(c.daily ? [["The daily check", () => { c.daily = false; }] as const] : []),
    ...c.repos.map((r) => [`Project: ${tilde(r)}`, () => { c.repos = c.repos.filter((x) => x !== r); }] as const),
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

/** Claude Code shows the answer under a heading that sounds like an error. */
export async function runForPerson(action: string, args: string, ask: Ask): Promise<string> {
  return `This is Watch's answer, not an error.\n${await answerFor(action, args, ask)}`;
}

async function answerFor(action: string, args: string, ask: Ask): Promise<string> {
  const numbers = args.split(/[\s,]+/).filter(Boolean);
  try { return action === "stop" ? await stopInForm(ask) : await approveInForms(numbers, ask); } catch (e) {
    if (!(e instanceof CutOff)) return (e as Error).message;
    return `The terminal version of Claude Code cuts off a form this long, so you weren't asked. The Claude app shows it whole. Here, paste this line in a terminal:\n${line(`approve ${numbers.length ? numbers.join(" ") : (loadScan()?.findings ?? []).flatMap((f, i) => (canApprove(f) ? [i + 1] : [])).join(" ")}`)}`;
  }
}
