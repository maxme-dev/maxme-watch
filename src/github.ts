// The newest main branch of your projects on GitHub, in a copy of Watch's own. Your folders are never fetched into or changed.
import { constants, cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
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
const addressesOf = (url: string) => (repo: string) => [/^https:/.test(url) ? `https://github.com/${repo}.git` : url, `https://github.com/${repo}.git`];
/** What the main branch is now. One small question to GitHub, nothing is downloaded. */
async function newestOf(addresses: string[], go: Git) {
  for (const [i, from] of addresses.entries()) {
    const sign = i ? GH : [], r = await go([...CALM, ...sign, "ls-remote", "--symref", from, "HEAD"], home());
    if (r.code === 0) return { from, sign, branch: r.out.match(/^ref: refs\/heads\/(\S+)\s+HEAD$/m)?.[1], commit: r.out.match(/^([0-9a-f]{40,64})\s+HEAD$/m)?.[1] };
  }
  return undefined;
}
/** The newest commit of a project's main branch, or undefined when GitHub doesn't say. */
export async function headOf(url: string, go: Git = git, addresses = addressesOf(url)): Promise<string | undefined> {
  const repo = slugOf(url);
  mkdirSync(home(), { recursive: true, mode: 0o700 });
  return repo ? (await newestOf(addresses(repo), go))?.commit : undefined;
}

/** Brings Watch's copy of a project up to the newest commit of its main branch. Uses the git or gh sign-in you already have, and only reads. */
export async function copyOf(url: string, go: Git = git, addresses = addressesOf(url)): Promise<Result<Copy>> {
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
    const there = await newestOf(addresses(repo), go);
    if (!there) return earlier("GitHub could not be reached, or gave no access");
    const { from, sign, branch, commit: newest } = there;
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

/** How many earlier states of a project are looked at. */
const STATES = 5;
/** Shows what the main branch was at earlier checks, newest first, until `see` has seen enough. Each is taken from Watch's copy, in a copy of that. False when the copy could not be used now. */
export async function earlierStates(repo: string, see: (dir: string) => boolean | Promise<boolean>, go: Git = git): Promise<boolean> {
  const dir = placeFor(repo), old = `${dir}.before`;
  if (!existsSync(join(dir, ".git"))) return false;
  return alone(dir, async () => {
    try {
      const now = (await go(["rev-parse", "HEAD"], dir)).out.trim(), past = [...new Set((await go(["reflog", "show", "--format=%H", "HEAD"], dir)).out.split("\n"))].filter((c) => /^[0-9a-f]{40,64}$/.test(c) && c !== now).slice(0, STATES);
      if (!past.length) return true;
      rmSync(old, { recursive: true, force: true });
      cpSync(dir, old, { recursive: true, mode: constants.COPYFILE_FICLONE });
      for (const c of past) if ((await go([...CALM, "checkout", "-q", "--force", "--detach", c], old)).code === 0 && await see(old)) break;
      return true;
    } finally { rmSync(old, { recursive: true, force: true }); }
  }, () => false);
}
export const copyDir = placeFor;

/** Removes the copies of projects that aren't watched any more. */
export function dropCopies(used: string[]): void {
  const keep = new Set(used.map((r) => placeFor(r)));
  let there: string[] = [];
  try { there = readdirSync(home()); } catch { return; }
  for (const n of there) if (/^[0-9a-f]{16}(?:\.json|\.before)?$/.test(n) && !keep.has(join(home(), n.slice(0, 16)))) rmSync(join(home(), n), { recursive: true, force: true });
}
