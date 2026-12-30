// Where each project is read from: its main branch on GitHub if it has one, otherwise the folder on this computer.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import { copyOf, headOf, slugOf, type Copy } from "./github.js";
import type { Result } from "./net.js";
import { LOCKS, parseLock, shareable, SKIP, type Part, type Repo } from "./repos.js";
import { mapLimit, quote } from "./util.js";

/** Asks git about a folder of yours, without changing anything in it, not even git's own notes. */
export function ask(dir: string, ...args: string[]): string | undefined {
  try { return execFileSync("git", ["-c", "core.fsmonitor=false", "-C", dir, ...args], { encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } }); } catch { return undefined; }
}

/** A git folder in a watched folder. `at` is where in the watched folder, `prefix` where in the repository. */
interface Place { at: string; prefix: string; url?: string; /** It is inside another git folder, so it is no part of that project on GitHub. */ inner?: boolean }
/** The watched folder when it is in git, or else every git folder in it. */
function places(path: string): Place[] {
  const url = (dir: string) => ask(dir, "remote", "get-url", "origin")?.trim(), prefix = ask(path, "rev-parse", "--show-prefix");
  if (prefix !== undefined) return [{ at: "", prefix: prefix.trim().replace(/\/$/, ""), url: url(path) }];
  const out: Place[] = [];
  const walk = (dir: string, depth: number, inner: boolean) => {
    let inside;
    try { inside = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    const top = depth > 0 && inside.some((e) => e.name === ".git");
    if (top) out.push({ at: relative(path, dir).split(sep).join("/"), prefix: "", url: url(dir), ...(inner ? { inner } : {}) });
    if (depth < 6) for (const e of inside) if (e.isDirectory() && !SKIP.has(e.name)) walk(join(dir, e.name), depth + 1, inner || top);
  };
  walk(path, 0, false);
  return out;
}

export interface Source {
  path: string;
  /** Which files are read from somewhere else. Empty when all of it is read here. */
  parts: Part[];
  /** Names the place, so that the history notices when it changes. */
  id: string;
  /** Part of it should come from GitHub, but could not. Says nothing about what is fixed. */
  stuck?: boolean;
  /** For the report on this computer. */
  say: string;
  /** The GitHub projects it uses. */
  uses: string[];
  /** The commit that was read of each of them. Empty when GitHub could not be read now. */
  commits: Record<string, string>;
}

type Get = (url: string) => Promise<Result<Copy>>;
export async function findSources(paths: string[], get: Get = copyOf): Promise<Source[]> {
  const asked = new Map<string, Promise<Result<Copy>>>();
  const once = (url: string) => { const k = slugOf(url)!.toLowerCase(); if (!asked.has(k)) asked.set(k, get(url)); return asked.get(k)!; };
  return mapLimit(paths, 6, async (path): Promise<Source> => {
    const found = places(path), parts: Part[] = [], says: string[] = [], ids: string[] = [], first = new Map<string, string>(), uses: string[] = [], commits: Record<string, string> = {};
    let stuck = false;
    for (const p of found) {
      if (p.inner) { parts.push({ at: p.at, here: true, branch: "" }); says.push(`${quote(p.at, 60)}: this computer, because it is a separate project inside another one`); continue; }
      const slug = slugOf(p.url), name = p.at ? `${quote(p.at, 60)}: ` : "";
      if (!slug) { says.push(`${name}this computer, because it has no address on GitHub`); continue; }
      const same = first.get(slug.toLowerCase());
      uses.push(slug);
      const got = await once(p.url!);
      commits[slug.toLowerCase()] = got.ok && !got.value.late ? got.value.commit : "";
      if (!got.ok) { stuck = true; says.push(`${name}this computer, because ${got.error}`); continue; }
      const c = got.value, dir = p.prefix ? join(c.dir, p.prefix) : c.dir;
      if (same !== undefined) { parts.push({ at: p.at, branch: c.branch }); says.push(`${name}the same project as ${quote(same, 60)}, so it is read once`); continue; }
      if (!existsSync(dir)) { says.push(`${name}this computer, because GitHub's ${quote(c.branch, 60)} doesn't have this folder`); continue; }
      first.set(slug.toLowerCase(), p.at);
      parts.push({ at: p.at, dir, branch: c.branch });
      ids.push(`${p.at}=${slug.toLowerCase()}/${p.prefix}`);
      says.push(`${name}GitHub ${quote(c.branch, 60)} at ${c.commit.slice(0, 7)}${c.late ? `, as read on ${c.at.slice(0, 10)}, because ${c.late}` : ""}`);
    }
    if (!found.length) says.push("this computer, because it isn't in git");
    else if (found.some((p) => p.at) && uses.length) says.push("everything else: this computer");
    return { path, parts, id: ids.length ? `github:${ids.sort().join(",")}` : "computer", ...(stuck ? { stuck } : {}), say: says.join("; "), uses, commits };
  });
}

/** Whether a project changed on GitHub since the last check: "new" when it did, "again" when the last check could not see all of it. */
export async function movedOn(paths: string[], known: Record<string, string>, head: (url: string) => Promise<string | undefined> = headOf): Promise<"new" | "again" | undefined> {
  const urls = new Map(paths.flatMap(places).flatMap((p) => { const slug = p.inner ? undefined : slugOf(p.url); return slug ? [[slug.toLowerCase(), p.url!] as const] : []; }));
  const said = await mapLimit([...urls], 6, async ([slug, url]) => { const now = await head(url); return !now || known[slug] === now ? undefined : known[slug] === "" ? "again" as const : "new" as const; });
  return said.includes("new") ? "new" : said.includes("again") ? "again" : undefined;
}

/** The files that only this computer has: not committed, or in commits that aren't on GitHub. Keys are looked for in these too, before they are shared. */
export function onlyHere(source: Source): Repo | undefined {
  const files = source.parts.filter((p) => !p.here).flatMap(({ at }) => {
    const dir = join(source.path, at), list = (...args: string[]) => (ask(dir, ...args) ?? "").split("\0");
    return [...list("diff-index", "--relative", "--name-only", "-z", "HEAD"), ...list("ls-files", "-z", "--others", "--exclude-standard"), ...list("log", "--relative", "--format=", "--name-only", "-z", "HEAD", "--not", "--remotes=origin")]
      .map((f) => f.trim()).filter((f) => f && shareable(f)).map((f) => (at ? `${at}/${f}` : f));
  });
  return files.length ? { path: source.path, name: basename(source.path), git: !source.parts.some((p) => p.at), files: [...new Set(files)], direct: [], locked: [], names: new Set(), problems: [] } : undefined;
}

/** Package versions that this folder once shared with GitHub's main branch. When Watch starts to read GitHub, one of these that is gone there was really replaced. */
export function onceShared(source: Source): Set<string> {
  const out = new Set<string>();
  for (const { at, branch } of source.parts.filter((p) => !p.here)) {
    const dir = join(source.path, at), base = ask(dir, "merge-base", "HEAD", `refs/remotes/origin/${branch}`)?.trim();
    if (!base) continue;
    for (const f of (ask(dir, "ls-tree", "-r", "-z", "--name-only", base) ?? "").split("\0").filter((x) => LOCKS.has(basename(x)))) {
      try { for (const p of parseLock(f, ask(dir, "show", `${base}:./${f}`) ?? "").all) out.add(`${p.ecosystem}:${p.name}@${p.version}`); } catch { /* it proves nothing */ }
    }
  }
  return out;
}
