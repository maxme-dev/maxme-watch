// Check 9: projects that would install a package version in its first day, when a stolen package is most often still online. It reads settings files only.
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { isSample, LOCKS, placeOf, type Repo } from "./repos.js";
import type { Finding } from "./types.js";
import { quote, readJson, redact, today } from "./util.js";
import { compare } from "./versions.js";

export type Tool = "npm" | "pnpm" | "yarn" | "bun" | "uv" | "poetry";
const LOCK: Record<string, Tool> = { "package-lock.json": "npm", "npm-shrinkwrap.json": "npm", "pnpm-lock.yaml": "pnpm", "yarn.lock": "yarn", "bun.lock": "bun", "uv.lock": "uv", "poetry.lock": "poetry" };
/** The version of an installed tool, asked from the home folder, so a project can't answer for it. */
export type Version = (tool: Tool) => Promise<string | undefined>;
export const installed: Version = (tool) => new Promise((done) => execFile(tool, ["--version"], { cwd: homedir(), timeout: 15000, encoding: "utf8", windowsHide: true, env: { ...process.env, NO_UPDATE_NOTIFIER: "1", CI: "1" } }, (e, out) => done(e ? undefined : out.match(/\d+\.\d+\.\d+/)?.[0])));

const atLeast = (v: string | undefined, min: string) => v !== undefined && (compare(v, min) ?? -1) >= 0;
const LOOSE = "pnpm waits a day by itself, but still installs a newer version when no older one fits";
const text = (f: string) => { try { return readFileSync(f, "utf8"); } catch { return ""; } };
const plain = (v: string) => v.trim().replace(/^["']|["']$/g, "");
/** The first text that has the setting decides. Undefined when none has it. */
function setting(texts: string[], find: RegExp): string | undefined {
  for (const t of texts) { const m = t.match(find); if (m) return plain(m[1]); }
  return undefined;
}
/** TOML with the table name in front of every key, so a setting counts only in the table it belongs to. */
function flat(toml: string): string {
  let table = "";
  return toml.split(/\r?\n/).map((l) => { const t = l.match(/^\s*\[{1,2}\s*([^[\]=,]+?)\s*\]{1,2}\s*(?:#.*)?$/); if (t) { table = `${t[1]}.`; return `[${t[1]}]`; } return /^\s*(?:"[^"=]*"|[\w.-]+)\s*=/.test(l) ? table + l.trim() : l; }).join("\n");
}
/** The items of a list in YAML or TOML, or a single value. The first text that has the key decides. */
function list(texts: string[], key: string): string[] {
  const at = new RegExp(`^${key}[ \\t]*[:=][ \\t]*`, "m");
  for (const t of texts) {
    const clean = t.replace(/(^|[ \t])#.*$/gm, ""), m = clean.match(at);
    if (!m) continue;
    const rest = clean.slice(m.index! + m[0].length), line = rest.split(/\r?\n/, 1)[0].trim();
    if (rest.startsWith("[")) return [...rest.slice(1, rest.includes("]") ? rest.indexOf("]") : undefined).matchAll(/"([^"\n]*)"|'([^'\n]*)'|([^\s,'"]+)/g)].map((x) => x[1] ?? x[2] ?? x[3]).filter(Boolean);
    if (line) return [plain(line)];
    const out: string[] = [];
    for (const l of rest.split(/\r?\n/).slice(1)) { const i = l.match(/^[ \t]*-[ \t]+(.*)$/); if (i) out.push(plain(i[1])); else if (l.trim()) break; }
    return out;
  }
  return [];
}

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const UNITS: [RegExp, number][] = [[/^(?:ms|millis.*)$/, 1], [/^s(?:ecs?|econds?)?$/, SECOND], [/^m(?:ins?|inutes?)?$/, MINUTE], [/^h(?:rs?|ours?)?$/, HOUR], [/^d(?:ays?)?$/, DAY], [/^w(?:ks?|eeks?)?$/, 7 * DAY]];
/** How long a setting waits, in milliseconds. Every tool counts a bare number in its own unit. Undefined when it can't be read. */
function length(value: string, unit: number): number | undefined {
  const v = value.trim().toLowerCase();
  if (/^(?:false|null|)$/.test(v)) return 0;
  if (/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(v)) return Number(v) * unit;
  const iso = v.match(/^p(?:(\d+)w)?(?:(\d+)d)?(?:t(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?)?$/);
  if (iso) return Number(iso[1] ?? 0) * 7 * DAY + Number(iso[2] ?? 0) * DAY + Number(iso[3] ?? 0) * HOUR + Number(iso[4] ?? 0) * MINUTE + Number(iso[5] ?? 0) * SECOND;
  if (/^\d{4}-\d\d-\d\d/.test(v)) { const at = Date.parse(value.trim()); return Number.isNaN(at) ? undefined : Date.now() - at; }
  const parts = [...v.replace(/^-/, "").replace(/\s+ago$/, "").matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)[\s,]*/g)];
  if (!parts.length || parts.map((p) => p[0]).join("") !== v.replace(/^-/, "").replace(/\s+ago$/, "")) return undefined;
  let sum = 0;
  for (const p of parts) { const u = UNITS.find(([r]) => r.test(p[2])); if (!u) return undefined; sum += Number(p[1]) * u[1]; }
  return sum;
}
const say = (ms: number) => { const [n, unit] = ms >= HOUR ? [ms / HOUR, "hour"] : ms >= MINUTE ? [ms / MINUTE, "minute"] : [ms / SECOND, "second"], r = Math.floor(n * 10) / 10; return `${r} ${unit}${r === 1 ? "" : "s"}`; };

/** Why nothing waits here, or what is let through although something does. */
interface State { gap?: string | null; notes?: string[] }
const UNREAD = "a waiting time is set, but Watch can't read how long it is";
/** `off` is what to say when there is no wait. */
const judge = (ms: number | undefined, off: string): State => (ms === undefined ? { notes: [UNREAD] } : ms <= 0 ? { gap: off } : ms < DAY ? { gap: `it waits only ${say(ms)}, less than a day` } : {});

const BARE = ["q0z", "k7-w", "lodash"], SCOPED = ["@q0/z", "@k7/w-x", "@types/node"];
/** `*` stops at the slash of a scope in npm and Yarn, and not in pnpm. */
function matcher(pattern: string, slash: boolean): (name: string) => boolean {
  const p = pattern.replace(/\*{3,}/g, "**");
  if (p.length > 200 || (p.match(/\*+/g)?.length ?? 0) > 6) return () => false;
  const r = new RegExp(`^${p.split(/(\*\*\/|\*+|\?)/).map((x) => (x === "**/" ? "(?:.*/)?" : x === "**" || (x === "*" && slash) ? ".*" : x === "*" ? "[^/]*" : x === "?" ? "[^/]" : x.replace(/[.+^${}()|[\]\\]/g, "\\$&"))).join("")}$`);
  return (name) => r.test(name);
}
const shown = (p: string) => { const own = p.match(/^@([^/*?]+)\/\*+$/); return own ? `all of @${own[1]}` : quote(p.replace(/\*+/g, "…"), 60); };
/** Packages that don't wait. A list that lets every package through is no wait at all; a shorter one is only worth showing. */
function exempt(tool: Tool, items: string[]): State {
  const names = items.map((i) => { const at = i.lastIndexOf("@"); return tool === "yarn" && at > 0 ? { name: i.slice(0, at), text: /^\*?$/.test(i.slice(at + 1)) ? i.slice(0, at) : i } : { name: i, text: i }; });
  let bare = false, scoped = false;
  const narrow: string[] = [];
  for (const { name, text: t } of names) {
    // npm reads "!" as part of the name, pnpm and Yarn as "everything but". Bun, uv and Poetry know no patterns.
    if (tool === "npm" && name.startsWith("!")) continue;
    if (name.startsWith("!")) { bare = scoped = true; continue; }
    if (!/[*?]/.test(name)) { narrow.push(quote(t, 60)); continue; }
    if (tool === "bun" || tool === "poetry") continue;
    const m = matcher(name, tool === "pnpm"), b = BARE.every(m), s = SCOPED.every(m);
    bare ||= b; scoped ||= s;
    if (!b && !s) narrow.push(shown(t));
  }
  if (bare || scoped) return { gap: `a waiting time is set, but ${bare && scoped ? "every package" : bare ? "every package without a scope such as @name" : "every package with a scope such as @name"} is exempt from it` };
  return narrow.length ? { notes: [`not waiting: ${narrow.slice(0, 5).join(", ")}${narrow.length > 5 ? ` and ${narrow.length - 5} more` : ""}`] } : {};
}
/** The first gap counts. Notes matter only where something waits. */
const both = (...s: State[]): State => { const g = s.find((x) => x.gap); return g ? { gap: g.gap } : { notes: s.flatMap((x) => x.notes ?? []) }; };

const PYPI = /^(?:pypi|https?:\/\/(?:www\.)?pypi\.org(?:\/.*)?)$/i;
function uv(texts: string[]): State {
  const env = process.env.UV_EXCLUDE_NEWER, off = "no waiting time is set", away: string[] = [];
  const own = (body: string, key: string) => {
    const inline = body.match(new RegExp(`^${key}[ \\t]*=[ \\t]*\\{([^}]*)\\}`, "m"))?.[1] ?? "", rows = [...body.matchAll(new RegExp(`^${key}\\.([^=\\n]+)=([^#\\n]*)`, "gm"))].map((m) => [m[1], m[2]]);
    for (const [name, value] of [...[...inline.matchAll(/([\w."'-]+)\s*=\s*("[^"]*"|'[^']*'|[^\s,]+)/g)].map((m) => [m[1], m[2]]), ...rows]) if ((length(plain(value), DAY) ?? DAY) < DAY) away.push(plain(name));
  };
  let main = env || setting(texts, /^exclude-newer[ \t]*=[ \t]*([^#\n]*)/m);
  for (const t of texts) {
    own(t, "exclude-newer-package");
    for (const part of t.split(/^(?=\[)/m).filter((x) => x.startsWith("[index]"))) {
      const get = (k: string) => setting([part], new RegExp(`^index\\.${k}[ \\t]*=[ \\t]*([^#\\n]*)`, "m")), wait = get("exclude-newer"), name = get("name") ?? get("url") ?? "";
      own(part, "index\\.exclude-newer-package");
      if (wait === undefined) continue;
      if (get("default") === "true" || PYPI.test(get("url") ?? "")) main = wait;
      else if ((length(wait, DAY) ?? DAY) < DAY) away.push(`everything from ${redact(name)}`);
    }
  }
  return main === undefined ? { gap: off } : both(judge(length(main, DAY), off), exempt("uv", [...new Set(away)]));
}

/** Whether something waits here, and what is let through. */
export async function waiting(tool: Tool, dir: string, version: Version): Promise<State> {
  const home = homedir(), conf = process.env.XDG_CONFIG_HOME || join(home, ".config"), support = join(home, "Library/Application Support"), here = (f: string) => text(join(dir, f)), none = "no waiting time is set", off = "waiting is switched off";
  let named: string | undefined;
  try { const p = readJson(join(dir, "package.json"))?.packageManager; named = typeof p === "string" && p.startsWith(`${tool}@`) ? p.match(/\d+\.\d+\.\d+/)?.[0] : undefined; } catch { /* reported by the package check */ }
  /** Repeated lines of an .npmrc. The first file that has any decides. */
  const rows = (texts: string[], key: string) => { for (const t of texts) { const all = [...t.matchAll(new RegExp(`^[ \\t]*${key}(?:\\[\\])?[ \\t]*=[ \\t]*(.*)$`, "gm"))]; if (all.length) return all.map((m) => plain(m[1].replace(/\s[;#].*$/, ""))).filter(Boolean); } return []; };
  switch (tool) {
    case "npm": {
      const files = [here(".npmrc"), text(join(home, ".npmrc"))], get = (t: string, k: string) => { const v = rows([t], k)[0]; return v === "null" ? undefined : v; };
      // `before` is a fixed date, and wins over `min-release-age` in the same file.
      const from = files.find((t) => get(t, "before") ?? get(t, "min-release-age")) ?? "", before = get(from, "before"), age = get(from, "min-release-age");
      if (before) { const at = Date.parse(before); return both(judge(Number.isNaN(at) ? undefined : Date.now() - at, none), exempt(tool, rows(files, "min-release-age-exclude"))); }
      const state = judge(length(age ?? "", DAY), none);
      if (state.gap === none) return state;
      const v = await version("npm");
      return v && !atLeast(v, "11.10.0") ? { gap: `a waiting time is set, but npm ${v} is too old to know it (11.10 or later does)` } : both(state, exempt(tool, rows(files, "min-release-age-exclude")));
    }
    case "pnpm": {
      const v = named ?? (await version("pnpm")), eleven = atLeast(v, "11.0.0"), space = here("pnpm-workspace.yaml");
      // From version 11 on, pnpm reads its settings from YAML files only. Before that, the ones outside the project came from rc files.
      const yaml = [space, ...(eleven || !v ? [text(join(conf, "pnpm/config.yaml")), text(join(home, "Library/Preferences/pnpm/config.yaml"))] : [])];
      const rc = eleven ? [] : [here(".npmrc"), text(join(home, ".npmrc")), text(join(conf, "pnpm/rc")), text(join(home, "Library/Preferences/pnpm/rc"))];
      const set = setting(yaml, /^minimumReleaseAge[ \t]*:[ \t]*([^#\n]*)/m) ?? rows(rc, "minimum-release-age")[0], strict = setting(yaml, /^minimumReleaseAgeStrict[ \t]*:[ \t]*([^#\n]*)/m);
      const away = () => { const y = list(yaml, "minimumReleaseAgeExclude"); return exempt(tool, y.length ? y : rows(rc, "minimum-release-age-exclude")); };
      if (set === undefined) return eleven ? both(away(), strict === "true" ? {} : { notes: [LOOSE] }) : { gap: v ? `pnpm ${v} has no waiting time of its own before version 11` : "no waiting time is set, and Watch could not tell the version of pnpm" };
      const state = judge(length(set, MINUTE), off);
      return state.gap === off ? state : v && !atLeast(v, "10.16.0") ? { gap: `a waiting time is set, but pnpm ${v} is too old to know it (10.16 or later does)` } : both(state, away(), strict === "false" ? { notes: ["minimumReleaseAgeStrict is false, so pnpm still installs a newer version when no older one fits"] } : {});
    }
    case "yarn": {
      if (!/^__metadata:/m.test(here("yarn.lock"))) return { gap: "Yarn 1 can't wait" };
      const files = [here(".yarnrc.yml"), text(join(home, ".yarnrc.yml"))], set = setting(files, /^npmMinimalAgeGate[ \t]*:[ \t]*([^#\n]*)/m), v = named ?? files[0].match(/^yarnPath:.*yarn-(\d+\.\d+\.\d+)/m)?.[1];
      const state = set === undefined ? (atLeast(v, "4.15.0") ? {} : { gap: none }) : judge(length(set, MINUTE), off);
      if (state.gap === off || state.gap === none) return state;
      if (v && !atLeast(v, "4.10.0")) return { gap: `a waiting time is set, but Yarn ${v} is too old to know it (4.10 or later does)` };
      const scopes: string[] = [];
      for (const t of files) {
        let inside = false, scope = "";
        for (const l of t.split(/\r?\n/)) {
          if (/^\S/.test(l)) { if (!l.startsWith("#")) inside = /^npmScopes:/.test(l); continue; }
          const head = l.match(/^\s+["']?([\w.-]+)["']?:\s*(?:#.*)?$/), gate = l.match(/^\s+npmMinimalAgeGate:\s*([^#]*)/);
          if (inside && head) scope = head[1];
          if (inside && scope && gate && (length(plain(gate[1]), MINUTE) ?? DAY) < DAY) scopes.push(`@${scope}/*`);
        }
      }
      return both(state, exempt(tool, [...list(files, "npmPreapprovedPackages"), ...scopes]));
    }
    case "bun": {
      const files = [here("bunfig.toml"), text(join(process.env.XDG_CONFIG_HOME || home, ".bunfig.toml"))].map(flat);
      return both(judge(length(setting(files, /^install\.minimumReleaseAge[ \t]*=[ \t]*([^#\n]*)/m) ?? "", SECOND), none), exempt(tool, list(files, "install\\.minimumReleaseAgeExcludes")));
    }
    // A uv.toml, even an empty one, makes uv ignore the settings in pyproject.toml next to it.
    case "uv": return uv([existsSync(join(dir, "uv.toml")) ? flat(here("uv.toml")) : flat(here("pyproject.toml")).replace(/^(\[?)tool\.uv\./gm, "$1"), flat(text(join(conf, "uv/uv.toml")))]);
    case "poetry": {
      const files = [here("poetry.toml"), text(join(conf, "pypoetry/config.toml")), text(join(support, "pypoetry/config.toml"))].map(flat), sources = list(files, "solver\\.min-release-age-exclude-source");
      return both(judge(length(setting(files, /^solver\.min-release-age[ \t]*=[ \t]*([^#\n]*)/m) ?? "", DAY), none), sources.some((s) => PYPI.test(s)) ? { gap: "a waiting time is set, but everything from PyPI is exempt from it" } : {},
        exempt(tool, [...list(files, "solver\\.min-release-age-exclude"), ...sources.map((s) => `everything from ${redact(s)}`)]));
    }
  }
}

const HOW: Record<Tool, string> = {
  npm: "npm: min-release-age=7 in ~/.npmrc", pnpm: "pnpm: minimumReleaseAge: 10080 in pnpm-workspace.yaml", yarn: "Yarn 4: npmMinimalAgeGate: 7d in ~/.yarnrc.yml", bun: "Bun: minimumReleaseAge = 604800 under [install] in ~/.bunfig.toml",
  uv: "uv: exclude-newer = \"7 days\" in ~/.config/uv/uv.toml", poetry: "Poetry: poetry config solver.min-release-age 7",
};

/** The lock files that count, with the tool that reads each. */
export const projectLocks = (r: Repo) => r.files.filter((x) => LOCKS.has(basename(x)) && !isSample(x)).map((lock) => ({ lock, tool: LOCK[basename(lock)] }));

export async function checkCooldown(repos: Repo[], ask: Version = installed): Promise<Finding[]> {
  const known = new Map<Tool, Promise<string | undefined>>(), version: Version = (t) => { if (!known.has(t)) known.set(t, ask(t)); return known.get(t)!; };
  const entries: string[] = [], notes: string[] = [], tools = new Set<Tool>();
  let theirs = false, loose = false, away = false;
  for (const r of repos) for (const { tool, lock: f } of projectLocks(r)) {
    const at = dirname(f), state = await waiting(tool, dirname(placeOf(r, f)), version), where = `${r.name}${at === "." ? "" : `/${at}`} (${tool})`;
    if (state.gap) { entries.push(`${where}: ${state.gap}`); tools.add(tool); theirs ||= /less than a day|is exempt|switched off/.test(state.gap); }
    for (const n of state.notes ?? []) { notes.push(`${where}: ${n}`); loose ||= n === LOOSE; away ||= n.startsWith("not waiting: "); }
  }
  const out: Finding[] = [], base = { check: "package", outcome: "notice", action: "review", checked_at: today(), confidence: "high" } as const;
  // A setting that the installed version doesn't know would look like protection and do nothing.
  const how = async (t: Tool) => { const v = t === "npm" ? await version("npm") : undefined; return HOW[t] + (t !== "npm" || atLeast(v, "11.10.0") ? "" : v ? `, after updating npm: yours is ${v}, and only 11.10 or later knows this setting` : ", which needs npm 11.10 or later"); };
  if (entries.length) out.push({
    ...base, id: "waiting:packages", item: "brand-new package versions", entries: [...new Set(entries)].sort(),
    change: `${entries.length} project folder${entries.length > 1 ? "s" : ""} would install a version less than a day old, when a stolen package is most often still online`,
    next: `${theirs ? "A project's own setting wins over yours, so change a line that is too weak there first. " : ""}One line in your own settings makes every ${theirs ? "other " : ""}project wait. ${(await Promise.all([...tools].map(how))).join(". ")}. An urgent security fix then waits too, unless you exempt that package.`,
  });
  if (notes.length) out.push({
    ...base, id: "waiting:exceptions", item: "exceptions to the waiting time", entries: [...new Set(notes)].sort(), change: "New package versions wait in these projects, with exceptions. That can be on purpose",
    next: [away ? "Check that you know the names that don't wait." : "", loose ? "To make pnpm's wait strict, set it yourself: minimumReleaseAge: 1440 in pnpm-workspace.yaml. It then stops with an error instead of installing a newer version." : ""].filter(Boolean).join(" ") || "Look at the setting named above.",
    ...(loose ? { source_url: "https://pnpm.io/settings/dependency-resolution" } : {}),
  });
  return out;
}
