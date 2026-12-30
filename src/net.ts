// Every request goes out through here. A failure is returned as an error, never as "nothing found".
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { stateDir } from "./state.js";
import { sha } from "./util.js";

export type Result<T> = { ok: true; value: T } | { ok: false; error: string; missing?: boolean };
export type Fetch = typeof fetch;

async function get<T>(url: string, read: (r: Response) => Promise<T>, init: RequestInit, f: Fetch): Promise<Result<T>> {
  try {
    const r = await f(url, { ...init, headers: { "user-agent": "maxme-watch", ...init.headers }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) return { ok: false, error: `HTTP ${r.status}`, missing: r.status === 404 };
    return { ok: true, value: await read(r) };
  } catch (e) {
    return { ok: false, error: (e as Error).name === "TimeoutError" ? "timed out" : "could not connect or read the answer" };
  }
}
export const getJson = <T>(url: string, init: RequestInit = {}, f: Fetch = fetch) => get<T>(url, (r) => r.json() as Promise<T>, init, f);
export const getText = (url: string, f: Fetch = fetch) => get<string>(url, (r) => r.text(), {}, f);

export function git(args: string[], cwd?: string): Promise<{ code: number; out: string }> {
  // Nothing from a downloaded repo may run: no hooks, no odd transports, no prompts, no large-file filter.
  const safe = ["-c", "core.hooksPath=/dev/null", "-c", "protocol.allow=never", "-c", "protocol.https.allow=always", "-c", "protocol.ssh.allow=always", "-c", "core.fsmonitor=false", "-c", "core.autocrlf=false", "-c", "filter.lfs.smudge=", "-c", "filter.lfs.process=", "-c", "filter.lfs.required=false"];
  // Never the folder that a hook or another git command points to.
  const { GIT_DIR: _d, GIT_WORK_TREE: _w, GIT_INDEX_FILE: _i, ...env } = process.env;
  return new Promise((done) => execFile("git", [...safe, ...args], { cwd, timeout: 180000, maxBuffer: 32 << 20, encoding: "utf8", env: { ...env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "", GCM_INTERACTIVE: "never", GIT_SSH_COMMAND: "ssh -oBatchMode=yes", GIT_LFS_SKIP_SMUDGE: "1" } },
    (e, out) => done({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, out: out ?? "" })));
}

const SAFE_URL = /^(https:\/\/[\w.@:/~+-]+|git@[\w.-]+:[\w./~+-]+|ssh:\/\/[\w.@:/~+-]+)$/;
const SAFE_REF = /^[\w][\w./+-]*$/;
export const repoUrl = (repo: string) => `https://github.com/${repo}.git`;

export interface Checkout { dir: string; commit: string; dateOf: (path: string) => Promise<string | undefined> }

/** Downloads only the asked-for folders of a repo into Watch's own cache, always from scratch, so an old copy is never mistaken for the current one. */
export async function checkout(url: string, ref: string | undefined, paths: string[], history: boolean): Promise<Result<Checkout>> {
  if (!SAFE_URL.test(url) || (ref && (!SAFE_REF.test(ref) || ref.includes("..")))) return { ok: false, error: "its source address is not one Watch will download" };
  const dir = join(stateDir(), "cache", sha(JSON.stringify([url, ref, history, paths])).slice(0, 16));
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const steps: string[][] = [
    ["init", "-q"],
    ["remote", "add", "origin", url],
    ["config", "remote.origin.promisor", "true"],
    ["config", "remote.origin.partialclonefilter", "blob:none"],
    ["fetch", "-q", "--no-tags", "--filter=blob:none", ...(history ? [] : ["--depth=1"]), "origin", ref ?? "HEAD"],
  ];
  const clean = paths.map((p) => p.replace(/^\.?\/+|\/+$/g, "")).filter((p) => p && p !== ".");
  if (clean.length === paths.length) steps.push(["sparse-checkout", "set", "--no-cone", ...clean.map((p) => `/${p.replace(/([*?[\]\\!#])/g, "\\$1")}/`)]);
  steps.push(["checkout", "-q", "--detach", "FETCH_HEAD"]);
  for (const s of steps) if ((await git(s, dir)).code !== 0) return { ok: false, error: `could not download ${url}` };
  const commit = (await git(["rev-parse", "HEAD"], dir)).out.trim();
  return { ok: true, value: { dir, commit, dateOf: async (path) => (await git(["log", "-1", "--format=%cI", "HEAD", "--", path || "."], dir)).out.trim() || undefined } };
}

/** A path inside root, or null. */
export function inside(root: string, path: string): string | null {
  const p = resolve(root, path);
  return (p === resolve(root) || p.startsWith(resolve(root) + sep)) && existsSync(p) ? p : null;
}

export interface PackageInfo { versions: { version: string; date?: string; deprecated?: string }[]; latest?: string; url: string }

export async function npmInfo(name: string, f: Fetch = fetch): Promise<Result<PackageInfo>> {
  if (!/^(@[\w.~-]+\/)?[\w.~-]+$/.test(name)) return { ok: false, error: "not a valid package name" };
  const r = await getJson<{ "dist-tags"?: Record<string, string>; time?: Record<string, string>; versions?: Record<string, { deprecated?: string | boolean }> }>(`https://registry.npmjs.org/${name.replace("/", "%2f")}`, {}, f);
  if (!r.ok) return r;
  const { time = {}, versions = {} } = r.value;
  return { ok: true, value: {
    latest: r.value["dist-tags"]?.latest, url: `https://www.npmjs.com/package/${name}`,
    versions: Object.entries(versions).map(([version, v]) => ({ version, date: time[version], deprecated: v.deprecated ? String(v.deprecated === true ? "deprecated" : v.deprecated) : undefined })),
  } };
}

export async function pypiInfo(name: string, f: Fetch = fetch): Promise<Result<PackageInfo>> {
  if (!/^[\w.-]+$/.test(name)) return { ok: false, error: "not a valid package name" };
  const r = await getJson<{ info?: { version?: string }; releases?: Record<string, { upload_time_iso_8601?: string; yanked?: boolean; yanked_reason?: string }[]> }>(`https://pypi.org/pypi/${name}/json`, {}, f);
  if (!r.ok) return r;
  return { ok: true, value: {
    latest: r.value.info?.version, url: `https://pypi.org/project/${name}/`,
    versions: Object.entries(r.value.releases ?? {}).filter(([, files]) => files.length).map(([version, files]) => ({ version, date: files[0].upload_time_iso_8601, deprecated: files.every((x) => x.yanked) ? `yanked: ${files[0].yanked_reason || "no reason given"}` : undefined })),
  } };
}

export interface Advisory { id: string; aliases: string[]; severity: string; summary: string; fixed?: string }
export interface Locked { ecosystem: "npm" | "PyPI"; name: string; version: string; /** Named only in practice material. */ sample?: boolean; /** The lock file says only development needs it. */ devOnly?: boolean }
interface OsvVuln { id: string; aliases?: string[]; summary?: string; withdrawn?: string; database_specific?: { severity?: string }; affected?: { package?: { name?: string; ecosystem?: string }; ranges?: { type?: string; events?: Record<string, string>[] }[] }[] }

/** Known vulnerabilities for exact versions, from osv.dev. `incomplete` is set when some answers are missing. */
export async function advisories(packages: Locked[], pickFix: (installed: string, fixes: string[]) => string | undefined, f: Fetch = fetch): Promise<Result<{ found: Map<string, Advisory[]>; incomplete?: string }>> {
  const found = new Map<string, Advisory[]>();
  const hits: { p: Locked; id: string }[] = [];
  let incomplete: string | undefined;
  for (let i = 0; i < packages.length; i += 500) {
    const part = packages.slice(i, i + 500);
    const r = await getJson<{ results?: ({ vulns?: { id: string }[]; next_page_token?: string } | null)[] }>("https://api.osv.dev/v1/querybatch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ queries: part.map((p) => ({ package: { ecosystem: p.ecosystem, name: p.name }, version: p.version })) }) }, f);
    if (!r.ok) return r;
    if (r.value.results?.length !== part.length) return { ok: false, error: "osv.dev sent an incomplete answer" };
    r.value.results.forEach((x, n) => { for (const v of x?.vulns ?? []) hits.push({ p: part[n], id: v.id }); if (x?.next_page_token) incomplete = "osv.dev has more advisories than were read"; });
  }
  const ids = [...new Set(hits.map((h) => h.id))], details = new Map<string, OsvVuln>();
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { while (next < ids.length) { const id = ids[next++]; const r = await getJson<OsvVuln>(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`, {}, f); if (r.ok) details.set(id, r.value); else incomplete = "details of some advisories could not be read"; } }));
  for (const { p, id } of hits) {
    const d = details.get(id);
    if (d?.withdrawn) continue;
    const fixes = (d?.affected ?? []).filter((a) => a.package?.name?.toLowerCase() === p.name.toLowerCase()).flatMap((a) => a.ranges ?? []).filter((r) => r.type !== "GIT").flatMap((r) => r.events ?? []).map((e) => e.fixed).filter((x): x is string => Boolean(x));
    const key = `${p.ecosystem}:${p.name}@${p.version}`, all = found.get(key) ?? [];
    if (all.some((a) => a.id === id || a.aliases.includes(id) || d?.aliases?.includes(a.id))) continue;
    all.push({ id, aliases: d?.aliases ?? [], severity: id.startsWith("MAL-") ? "MALICIOUS" : (d?.database_specific?.severity ?? "UNRATED").toUpperCase(), summary: d?.summary ?? "", fixed: pickFix(p.version, fixes) });
    found.set(key, all);
  }
  return { ok: true, value: { found, incomplete } };
}
