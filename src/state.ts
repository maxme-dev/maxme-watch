import { homedir } from "node:os";
import { join } from "node:path";
import type { Left } from "./leftout.js";
import type { BaselineEntry, Finding } from "./types.js";
import { isObject, readJson, writeJson } from "./util.js";

export const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
export const claudeJson = () => (process.env.CLAUDE_CONFIG_DIR ? join(process.env.CLAUDE_CONFIG_DIR, ".claude.json") : join(homedir(), ".claude.json"));
export const stateDir = () => process.env.MAXME_WATCH_DIR || join(homedir(), ".maxme-watch");

export interface CustomVendor { name: string; feed: string; packages: string[]; hosts: string[] }
/** A Supabase project or Vercel team, read with your own signed-in command-line tool. No key is kept. */
export interface Cloud { kind: "supabase" | "vercel"; id: string; name: string }
export interface Config { repos: string[]; private: string[]; exclude: string[]; daily: boolean; waitDays: number; tools: Record<string, string>; vendors: CustomVendor[]; sites: string[]; clouds: Cloud[]; /** Projects where small package fixes may become a pull request by themselves. */ auto?: string[]; /** The private GitHub repository that gets the history, and what this computer is called there. */ log?: { repo: string; name: string } }
/** The last automatic fix in a project. `tried` holds the findings that are not tried again. */
export interface Auto { at: string; state: "running" | "opened" | "failed" | "later"; say: string; tried: string[]; pr?: string; name?: string; branch?: string }
export interface Decision { action: "ignore" | "snooze"; until?: string; fingerprint: string; at: string; /** Each place it was at, in files or projects. */ places?: string[] }
export interface Scan { at: string; findings: Finding[]; notes: string[]; /** Where each project was read from. Only for the report on this computer. */ sources?: { project: string; say: string }[]; firstRun: boolean; ignored: number; /** What a person said is no problem. */ left?: Left[] }

const file = (name: string) => join(stateDir(), name);
const strings = (x: unknown) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : []);

export function loadConfig(): Config {
  const c = readJson(file("config.json")) ?? {};
  return { repos: strings(c.repos), private: strings(c.private), exclude: strings(c.exclude), sites: strings(c.sites), auto: strings(c.auto), daily: c.daily === true, ...(isObject(c.log) && typeof c.log.repo === "string" && typeof c.log.name === "string" ? { log: { repo: c.log.repo, name: c.log.name } } : {}), waitDays: typeof c.waitDays === "number" && c.waitDays >= 0 ? c.waitDays : 7,
    clouds: (Array.isArray(c.clouds) ? c.clouds : []).filter(isObject).filter((x) => (x.kind === "supabase" || x.kind === "vercel") && typeof x.id === "string" && /^[A-Za-z0-9][\w-]*$/.test(x.id)).map((x) => ({ kind: x.kind as Cloud["kind"], id: String(x.id), name: String(x.name ?? x.id) })),
    tools: isObject(c.tools) ? Object.fromEntries(Object.entries(c.tools).filter((e): e is [string, string] => typeof e[1] === "string")) : {},
    vendors: (Array.isArray(c.vendors) ? c.vendors : []).filter(isObject).filter((v) => typeof v.name === "string" && typeof v.feed === "string").map((v) => ({ name: String(v.name), feed: String(v.feed), packages: strings(v.packages), hosts: strings(v.hosts) })) };
}
export const saveConfig = (c: Config) => writeJson(file("config.json"), c);
export const loadBaseline = () => readJson<Record<string, BaselineEntry>>(file("baseline.json"));
export const saveBaseline = (b: Record<string, BaselineEntry>) => writeJson(file("baseline.json"), b);
export const loadDecisions = () => readJson<Record<string, Decision>>(file("decisions.json")) ?? {};
export const saveDecisions = (d: Record<string, Decision>) => writeJson(file("decisions.json"), d);
export const loadScan = () => { const s = readJson<Scan>(file("latest.json")); return isObject(s) ? (s as unknown as Scan) : undefined; };
/** The last daily check, kept apart from the last report. `told` holds what a notice already mentioned. */
export interface Daily { at: string; findings: Finding[]; told: string[] }
export const loadDaily = () => { const d = readJson<Daily>(file("daily.json")); return isObject(d) && Array.isArray(d.findings) ? ({ ...d, told: strings(d.told) } as unknown as Daily) : undefined; };
export const saveDaily = (d: Daily) => writeJson(file("daily.json"), d);
export const loadAutos = (): Record<string, Auto> => { const a = readJson<Record<string, Auto>>(file("auto.json")); return isObject(a) ? Object.fromEntries(Object.entries(a).filter(([, x]) => isObject(x) && Array.isArray(x.tried))) : {}; };
export const saveAuto = (project: string, a: Auto) => writeJson(file("auto.json"), { ...loadAutos(), [project]: a });
export const saveScan = (s: Scan) => writeJson(file("latest.json"), s);

/** Changes when the thing you decided about changes, so an old "ignore" never hides something new. */
export const fingerprint = (f: Finding) => f.marks ? JSON.stringify({ marks: f.marks }) : JSON.stringify([f.outcome === "wait" ? "update" : f.outcome, f.available ?? "", f.deadline ?? "", f.plugin?.hash ?? "", f.outcome === "security" || f.outcome === "changed" ? f.change : "", (f.new_powers ?? []).length, ...(f.new_behaviour?.length ? [f.new_behaviour.map((d) => `${d.kind} ${d.detail}`).sort()] : []), ...(f.check === "cloud" || /^(?:route|workflow|waiting|startup-start):/.test(f.id) ? [f.change, f.entries ?? []] : []), ...(f.id.startsWith("workflow:") ? [[...new Set(f.matches?.map((m) => m.file))].sort()] : []), ...(f.scripts ? [[...f.scripts].sort()] : []), ...(f.id.startsWith("files:") ? [f.entries ?? []] : []),
  // A script gets a new name with every release, so only that it is in a script counts.
  ...(/^keys(?:-test)?:/.test(f.id) ? [(f.entries ?? []).map((e) => e.replace(/ and \d+ more$/, "").replace(/, in \/.*$/, ", in a script"))] : [])]);
const marksOf = (print: string) => { try { return strings((JSON.parse(print) as { marks?: unknown }).marks); } catch { return []; } };
export function isHidden(f: Finding, d: Record<string, Decision>, now = Date.now()): boolean {
  const x = d[f.id];
  if (!x) return false;
  // Old chats are deleted by themselves. A key that is gone doesn't bring the others back, but a new one does.
  if (f.marks) { const seen = new Set(marksOf(x.fingerprint)); if (f.marks.some((m) => !seen.has(m))) return false; }
  else if (x.fingerprint !== fingerprint(f)) return false;
  // Every place has to be one you saw. Fewer is fine. A decision from before 0.22.0 doesn't know its places, so it is asked again.
  if (f.places) { const known = [...(x.places ?? [])]; for (const p of f.places) { const i = known.indexOf(p); if (i < 0) return false; known.splice(i, 1); } }
  return x.action === "ignore" || Boolean(x.until && Date.parse(x.until) > now);
}

/** `@scope/*`, `name` or `prefix*`. These names are never sent to a registry. */
export const isPrivate = (name: string, patterns: string[]) => patterns.some((p) => (p.endsWith("*") ? name.startsWith(p.slice(0, -1)) : name === p));
