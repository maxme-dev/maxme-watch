// The newest main branch of your projects on GitHub, in a copy of Watch's own. Your folders are never fetched into or changed.
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git, type Result } from "./net.js";
import { stateDir } from "./state.js";
import { daysSince, isObject, readJson, sha, writeJson } from "./util.js";

/** owner/name, when an address is on github.com. */
export const slugOf = (url: string | undefined) => url?.match(/^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1];

export interface Copy { repo: string; branch: string; commit: string; dir: string; at: string; /** Why this is an earlier copy, when GitHub could not be read now. */ late?: string }

/** An earlier copy is used for this long when GitHub can't be read. */
const KEEP_DAYS = 14;
// What no check reads. Leaving it out keeps the copy small.
const HEAVY = "png jpg jpeg gif webp avif heic ico bmp tif tiff psd ai mp4 mov webm avi mp3 wav m4a ogg woff woff2 ttf otf eot pdf zip gz tgz tar 7z rar dmg exe bin wasm glb gltf onnx parquet sqlite db".split(" ");
const either = (ext: string) => [...ext].map((c) => (/[a-z]/.test(c) ? `[${c}${c.toUpperCase()}]` : c)).join("");
// On top of the safe settings in net.ts. Links are written as plain text, so none can lead out of the copy.
const CALM = ["core.symlinks=false", "submodule.recurse=false", "fetch.recurseSubmodules=false", "gc.auto=0", "maintenance.auto=false"].flatMap((x) => ["-c", x]);
const GH = ["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential"];

const home = () => join(stateDir(), "projects");
const placeFor = (repo: string) => join(home(), sha(repo.toLowerCase()).slice(0, 16));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One check at a time in a copy: the daily check can run while you start one yourself. */
async function alone<T>(dir: string, job: () => Promise<T>, busy: () => T): Promise<T> {
  const lock = `${dir}.lock`;
  mkdirSync(home(), { recursive: true, mode: 0o700 });
  for (let i = 0; ; i++) {
    try { mkdirSync(lock); break; } catch {
      if (i > 240) return busy();
      try { if (Date.now() - statSync(lock).mtimeMs > 10 * 60000) rmSync(lock, { recursive: true, force: true }); } catch { /* it was just given back */ }
      await sleep(250);
    }
  }
  try { return await job(); } finally { rmSync(lock, { recursive: true, force: true }); }
}

type Git = typeof git;
/** Brings Watch's copy of a project up to the newest commit of its main branch. Uses the git or gh sign-in you already have, and only reads. */
export async function copyOf(url: string, go: Git = git, addresses = (repo: string) => [/^https:/.test(url) ? `https://github.com/${repo}.git` : url, `https://github.com/${repo}.git`]): Promise<Result<Copy>> {
  const repo = slugOf(url);
  if (!repo) return { ok: false, error: "it isn't on GitHub" };
  const dir = placeFor(repo), note = `${dir}.json`;
  const earlier = (why: string): Result<Copy> => {
    let had: unknown;
    try { had = readJson(note); } catch { /* unreadable is the same as none */ }
    return isObject(had) && had.ready === true && had.repo === repo && typeof had.at === "string" && daysSince(had.at) <= KEEP_DAYS && existsSync(join(dir, ".git"))
      ? { ok: true, value: { repo, branch: String(had.branch), commit: String(had.commit), dir, at: had.at, late: why } } : { ok: false, error: why };
  };
  return alone(dir, async () => {
    let said: string | undefined, from = "", sign: string[] = [];
    for (const [i, address] of addresses(repo).entries()) {
      const more = i ? GH : [], r = await go([...CALM, ...more, "ls-remote", "--symref", address, "HEAD"], home());
      if (r.code === 0) { said = r.out; from = address; sign = more; break; }
    }
    if (said === undefined) return earlier("GitHub could not be reached, or gave no access");
    const branch = said.match(/^ref: refs\/heads\/(\S+)\s+HEAD$/m)?.[1], newest = said.match(/^([0-9a-f]{40,64})\s+HEAD$/m)?.[1];
    if (!branch || !newest) return { ok: false, error: "its main branch on GitHub is empty" };
    const now = earlier("");
    if (now.ok && now.value.commit === newest && now.value.branch === branch) { const at = new Date().toISOString(); writeJson(note, { ready: true, repo, branch, commit: newest, at }); return { ok: true, value: { repo, branch, commit: newest, dir, at } }; }

    const run = async (...args: string[]) => (await go([...CALM, ...sign, ...args], dir)).code === 0;
    if (!existsSync(join(dir, ".git"))) { rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true, mode: 0o700 }); if (!(await run("init", "-q", "--template="))) return { ok: false, error: "Watch's copy could not be made" }; }
    mkdirSync(join(dir, ".git", "info"), { recursive: true });
    // Comes before the project's own .gitattributes, so no filter set up on this computer runs on its files.
    writeFileSync(join(dir, ".git", "info", "attributes"), "* -filter -text -eol -ident -working-tree-encoding\n");
    const fetched = await run("config", "remote.origin.url", from) && await run("config", "remote.origin.promisor", "true") && await run("config", "remote.origin.partialclonefilter", "blob:none")
      && await run("fetch", "-q", "--no-tags", "--depth=1", "--filter=blob:none", "origin", `+refs/heads/${branch}`);
    if (!fetched) return earlier("the download from GitHub failed");
    // From here on the files are a mix of two versions until it is done.
    writeJson(note, { ready: false });
    const commit = (await go([...CALM, "rev-parse", "FETCH_HEAD"], dir)).out.trim();
    if (!/^[0-9a-f]{40,64}$/.test(commit) || !(await run("sparse-checkout", "set", "--no-cone", "/*", ...HEAVY.map((x) => `!*.${either(x)}`))) || !(await run("checkout", "-q", "--force", "--detach", commit))) return { ok: false, error: "the download from GitHub failed" };
    const at = new Date().toISOString();
    writeJson(note, { ready: true, repo, branch, commit, at });
    return { ok: true, value: { repo, branch, commit, dir, at } };
  }, () => earlier("another check was reading it"));
}

/** Removes the copies of projects that aren't watched any more. */
export function dropCopies(used: string[]): void {
  const keep = new Set(used.map((r) => placeFor(r)));
  let there: string[] = [];
  try { there = readdirSync(home()); } catch { return; }
  for (const n of there) if (/^[0-9a-f]{16}(?:\.json)?$/.test(n) && !keep.has(join(home(), n.slice(0, 16)))) rmSync(join(home(), n), { recursive: true, force: true });
}
