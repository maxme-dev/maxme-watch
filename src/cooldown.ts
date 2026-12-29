// Check 9: projects that would install a package version in its first hours, when a stolen package is most often still online. It reads settings files only.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { isSample, LOCKS, type Repo } from "./repos.js";
import type { Finding } from "./types.js";
import { readJson, today } from "./util.js";
import { compare } from "./versions.js";

type Tool = "npm" | "pnpm" | "yarn" | "bun" | "uv" | "poetry";
const LOCK: Record<string, Tool> = { "package-lock.json": "npm", "npm-shrinkwrap.json": "npm", "pnpm-lock.yaml": "pnpm", "yarn.lock": "yarn", "bun.lock": "bun", "uv.lock": "uv", "poetry.lock": "poetry" };
/** The version of an installed tool, asked from the home folder, so a project can't answer for it. */
export type Version = (tool: Tool) => Promise<string | undefined>;
const installed: Version = (tool) => new Promise((done) => execFile(tool, ["--version"], { cwd: homedir(), timeout: 15000, encoding: "utf8", windowsHide: true, env: { ...process.env, NO_UPDATE_NOTIFIER: "1", CI: "1" } }, (e, out) => done(e ? undefined : out.match(/\d+\.\d+\.\d+/)?.[0])));

const text = (f: string) => { try { return readFileSync(f, "utf8"); } catch { return ""; } };
/** The first file that has the setting decides. Undefined when none has it. */
function setting(files: string[], find: RegExp): string | undefined {
  for (const f of files) { const m = text(f).match(find); if (m) return m[1].trim().replace(/^["']|["']$/g, ""); }
  return undefined;
}
const on = (v: string | undefined) => v !== undefined && !/^(?:0+(?:\.0+)?\s*[a-z]*|false|null|)$/i.test(v);
const atLeast = (v: string | undefined, min: string) => v !== undefined && (compare(v, min) ?? -1) >= 0;

/** Why nothing waits here, or null when something does. */
async function gap(tool: Tool, dir: string, version: Version): Promise<string | null> {
  const home = homedir(), conf = process.env.XDG_CONFIG_HOME || join(home, ".config"), support = join(home, "Library/Application Support"), here = (...f: string[]) => f.map((x) => join(dir, x));
  let named: string | undefined;
  try { const p = readJson(join(dir, "package.json"))?.packageManager; named = typeof p === "string" && p.startsWith(`${tool}@`) ? p.match(/\d+\.\d+\.\d+/)?.[0] : undefined; } catch { /* reported by the package check */ }
  switch (tool) {
    case "npm": {
      const files = [...here(".npmrc"), join(home, ".npmrc")];
      if (setting(files, /^[ \t]*before[ \t]*=[ \t]*(\S.*)$/m)) return null;
      if (!on(setting(files, /^[ \t]*min-release-age[ \t]*=[ \t]*(.*)$/m))) return "no waiting time is set";
      const v = await version("npm");
      return v && !atLeast(v, "11.10.0") ? `a waiting time is set, but npm ${v} is too old to know it (11.10 or later does)` : null;
    }
    case "pnpm": {
      const v = named ?? (await version("pnpm")), set = setting([...here("pnpm-workspace.yaml"), join(conf, "pnpm/config.yaml"), join(home, "Library/Preferences/pnpm/config.yaml")], /^[ \t]*minimumReleaseAge[ \t]*:[ \t]*([^#\n]*)/m)
        ?? setting([...here(".npmrc"), join(home, ".npmrc"), join(conf, "pnpm/rc"), join(home, "Library/Preferences/pnpm/rc")], /^[ \t]*minimum-release-age[ \t]*=[ \t]*(.*)$/m);
      if (set !== undefined) return !on(set) ? "waiting is switched off" : v && !atLeast(v, "10.16.0") ? `a waiting time is set, but pnpm ${v} is too old to know it (10.16 or later does)` : null;
      return atLeast(v, "11.0.0") ? null : v ? `pnpm ${v} has no waiting time of its own before version 11` : "no waiting time is set, and Watch could not tell the version of pnpm";
    }
    case "yarn": {
      if (!/^__metadata:/m.test(text(join(dir, "yarn.lock")))) return "Yarn 1 can't wait";
      const set = setting([...here(".yarnrc.yml"), join(home, ".yarnrc.yml")], /^npmMinimalAgeGate[ \t]*:[ \t]*([^#\n]*)/m), v = named ?? text(join(dir, ".yarnrc.yml")).match(/^yarnPath:.*yarn-(\d+\.\d+\.\d+)/m)?.[1];
      if (set !== undefined) return !on(set) ? "waiting is switched off" : v && !atLeast(v, "4.10.0") ? `a waiting time is set, but Yarn ${v} is too old to know it (4.10 or later does)` : null;
      return atLeast(v, "4.15.0") ? null : "no waiting time is set";
    }
    case "bun": return on(setting([...here("bunfig.toml"), join(process.env.XDG_CONFIG_HOME || home, ".bunfig.toml")], /^[ \t]*minimumReleaseAge[ \t]*=[ \t]*([^#\n]*)/m)) ? null : "no waiting time is set";
    case "uv": return on(process.env.UV_EXCLUDE_NEWER) || on(setting([...here("uv.toml", "pyproject.toml"), join(conf, "uv/uv.toml")], /^[ \t]*exclude-newer[ \t]*=[ \t]*([^#\n]*)/m)) ? null : "no waiting time is set";
    case "poetry": return on(setting([...here("poetry.toml"), join(conf, "pypoetry/config.toml"), join(support, "pypoetry/config.toml")], /^[ \t]*(?:solver\.)?min-release-age[ \t]*=[ \t]*([^#\n]*)/m)) ? null : "no waiting time is set";
  }
}

const HOW: Record<Tool, string> = {
  npm: "npm: min-release-age=7 in ~/.npmrc", pnpm: "pnpm: minimumReleaseAge: 10080 in pnpm-workspace.yaml", yarn: "Yarn 4: npmMinimalAgeGate: 7d in ~/.yarnrc.yml", bun: "Bun: minimumReleaseAge = 604800 under [install] in ~/.bunfig.toml",
  uv: "uv: exclude-newer = \"7 days\" in ~/.config/uv/uv.toml", poetry: "Poetry: poetry config solver.min-release-age 7",
};

export async function checkCooldown(repos: Repo[], ask: Version = installed): Promise<Finding[]> {
  const known = new Map<Tool, Promise<string | undefined>>(), version: Version = (t) => { if (!known.has(t)) known.set(t, ask(t)); return known.get(t)!; };
  const entries: string[] = [], tools = new Set<Tool>();
  for (const r of repos) for (const f of r.files.filter((x) => LOCKS.has(basename(x)) && !isSample(x))) {
    const tool = LOCK[basename(f)], at = dirname(f), why = await gap(tool, join(r.path, at), version);
    if (why) { entries.push(`${r.name}${at === "." ? "" : `/${at}`} (${tool}): ${why}`); tools.add(tool); }
  }
  if (!entries.length) return [];
  // A setting that the installed version doesn't know would look like protection and do nothing.
  const how = async (t: Tool) => { const v = t === "npm" ? await version("npm") : undefined; return HOW[t] + (t !== "npm" || atLeast(v, "11.10.0") ? "" : v ? `, after updating npm: yours is ${v}, and only 11.10 or later knows this setting` : ", which needs npm 11.10 or later"); };
  return [{
    id: "waiting:packages", check: "package", item: "brand-new package versions", outcome: "notice", action: "review", checked_at: today(), confidence: "high", entries: [...new Set(entries)].sort(),
    change: `${entries.length} project folder${entries.length > 1 ? "s" : ""} would install a version in its first hours, when a stolen package is most often still online`,
    next: `One line in your own settings makes every project wait. ${(await Promise.all([...tools].map(how))).join(". ")}. An urgent security fix then waits too, unless you exempt that package.`,
  }];
}
