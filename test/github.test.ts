import "./home.js";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { checkModels, type Retirement } from "../src/api.js";
import { checkSecrets } from "../src/code.js";
import { copyDir, copyOf, dropCopies, headOf, slugOf } from "../src/github.js";
import { add, loadHistory, record, saveHistory, settleUnclear, withOpen, type History, type Seen } from "../src/history.js";
import { logPage, partOf } from "../src/log.js";
import { VERSION } from "../src/mcp.js";
import { git } from "../src/net.js";
import { page } from "../src/page.js";
import { digest } from "../src/report.js";
import { checkEnv } from "../src/risky.js";
import { placeOf, readRepo } from "../src/repos.js";
import { lookBack } from "../src/scan.js";
import { findSources, movedOn, onceShared, onlyHere } from "../src/sources.js";
import type { Finding } from "../src/types.js";
import { readJson, writeJson } from "../src/util.js";
import { MADE } from "./made-keys.js";

const TOP = realpathSync(mkdtempSync(join(tmpdir(), "watch-github-"))), DIR = process.env.MAXME_WATCH_DIR = join(TOP, "state"), W = join(TOP, "work");
after(() => rmSync(TOP, { recursive: true, force: true }));
beforeEach(() => { for (const d of [DIR, W, join(TOP, "hub")]) rmSync(d, { recursive: true, force: true }); mkdirSync(W, { recursive: true }); });

const sh = (dir: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "protocol.file.allow=always", "-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const put = (dir: string, files: Record<string, string>) => { for (const [f, body] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), body); } };
const lock = (v: string, name = "next") => JSON.stringify({ lockfileVersion: 3, packages: { "": {}, [`node_modules/${name}`]: { version: v } } });
const app = (v: string) => ({ "package.json": JSON.stringify({ dependencies: { next: v } }), "package-lock.json": lock(v) });
/** A stand-in for GitHub, and a clone of it whose origin has a github.com address. */
function hub(repo: string, files: Record<string, string>, at = repo.split("/")[1], branch = "main") {
  const bare = join(TOP, "hub", `${repo}.git`), clone = join(W, at);
  mkdirSync(bare, { recursive: true }); sh(bare, "init", "-q", "--bare", "-b", branch); sh(bare, "config", "uploadpack.allowFilter", "true"); sh(bare, "config", "uploadpack.allowAnySHA1InWant", "true");
  mkdirSync(clone, { recursive: true }); sh(clone, "init", "-q", "-b", branch); put(clone, files); sh(clone, "add", "-A"); sh(clone, "commit", "-qm", "one"); sh(clone, "push", "-q", bare, `HEAD:${branch}`);
  sh(clone, "remote", "add", "origin", `https://github.com/${repo}.git`); sh(clone, "update-ref", `refs/remotes/origin/${branch}`, "HEAD");
  return { bare, clone, merge: (more: Record<string, string>, gone: string[] = []) => { const t = join(TOP, "hub", `t${Math.random()}`); sh(TOP, "clone", "-q", bare, t); put(t, more); for (const g of gone) sh(t, "rm", "-q", g); sh(t, "add", "-A"); sh(t, "commit", "-qm", "merged"); sh(t, "push", "-q", "origin", `HEAD:${branch}`); return sh(t, "rev-parse", "HEAD"); } };
}
const calls: string[] = [];
const local: typeof git = (args, cwd) => { calls.push(args.join(" ")); return git(["-c", "protocol.file.allow=always", ...args], cwd); };
const get = (url: string) => copyOf(url, local, (repo) => [`file://${join(TOP, "hub", `${repo}.git`)}`]);
const down = (url: string) => copyOf(url, async () => ({ code: 128, out: "" }));
/** Everything in a folder, git's own files too. */
const print = (dir: string): string => readdirSync(dir, { recursive: true, withFileTypes: true }).map((e) => { const f = join(e.parentPath, e.name); return e.isFile() ? `${f} ${statSync(f).mtimeMs} ${readFileSync(f).toString("base64")}` : f; }).sort().join("\n");
const versions = (r: { locked: { name: string; version: string }[] }) => r.locked.map((p) => `${p.name}@${p.version}`).sort();

test("only addresses on github.com count", () => {
  for (const u of ["https://github.com/acme/app.git", "https://x:y@github.com/acme/app", "git@github.com:acme/app.git", "ssh://git@github.com/acme/app"]) assert.equal(slugOf(u), "acme/app", u);
  for (const u of [undefined, "https://gitlab.com/acme/app.git", "https://github.com.evil.com/acme/app", "/srv/app.git"]) assert.equal(slugOf(u), undefined, u);
});

test("a merged fix counts without pulling, and the project's folder isn't touched", async () => {
  const h = hub("acme/app", app("15.0.0")), newest = h.merge(app("15.5.0")), before = print(h.clone);
  const [s] = await findSources([h.clone], get), r = readRepo(h.clone, s.parts);
  assert.deepEqual(versions(r), ["next@15.5.0"]); assert.equal(r.path, h.clone); assert.equal(r.name, "app");
  assert.equal(s.say, `GitHub main at ${newest.slice(0, 7)}`); assert.equal(s.stuck, undefined);
  onlyHere(s); onceShared(s);
  assert.equal(print(h.clone), before, "nothing in the folder or in its git data changed");
  assert.deepEqual(versions(readRepo(h.clone)), ["next@15.0.0"]);
});

test("nothing new on GitHub means one question and no download, and a newer commit replaces what is gone", async () => {
  const h = hub("acme/app", { ...app("15.0.0"), "old.ts": "a" }); await findSources([h.clone], get);
  calls.length = 0; await findSources([h.clone], get); assert.equal(calls.length, 1); assert.match(calls[0], /ls-remote/);
  h.merge({ "new.ts": "b" }, ["old.ts"]);
  const [s] = await findSources([h.clone], get), files = readRepo(h.clone, s.parts).files; assert.ok(files.includes("new.ts")); assert.ok(!files.includes("old.ts"));
});

test("nothing of a project runs while it is copied, and links can't lead out of the copy", async () => {
  const h = hub("acme/app", { ...app("15.0.0"), ".gitattributes": "*.ts filter=evil\n*.json text eol=crlf\n", "a.ts": "const a = 1;\n", "logo.PNG": "x", ".githooks/post-checkout": `#!/bin/sh\ntouch ${TOP}/ran\n` });
  writeFileSync(join(TOP, "secret.json"), "{}"); symlinkSync(join(TOP, "secret.json"), join(h.clone, "link.json")); sh(h.clone, "add", "-A"); sh(h.clone, "commit", "-qm", "two"); sh(h.clone, "push", "-q", h.bare, "HEAD:main");
  const evil: typeof git = (a, c) => local(["-c", `filter.evil.smudge=touch ${TOP}/ran; cat`, "-c", "filter.evil.required=true", ...a], c);
  const c = await copyOf("https://github.com/acme/app.git", evil, () => [`file://${h.bare}`]); assert.ok(c.ok);
  assert.equal(readFileSync(join(c.value.dir, "a.ts"), "utf8"), "const a = 1;\n"); assert.ok(!existsSync(join(TOP, "ran")));
  assert.equal(statSync(join(c.value.dir, "link.json")).isFile(), true); assert.equal(readFileSync(join(c.value.dir, "link.json"), "utf8"), join(TOP, "secret.json"));
  assert.ok(!existsSync(join(c.value.dir, "logo.PNG")), "pictures are left out"); assert.equal(statSync(c.value.dir).mode & 0o077, 0);
  assert.ok(readRepo(h.clone, [{ at: "", dir: c.value.dir, branch: "main" }]).files.includes("logo.PNG"), "but known by name");
});

test("a sign-in in an address isn't saved in the copy", async () => {
  hub("acme/app", app("15.0.0")); const seen: string[] = [];
  await copyOf("https://me:hunter22@github.com/acme/app.git", async (a) => { seen.push(a.join(" ")); return { code: 1, out: "" }; });
  assert.equal(seen.length, 2); assert.ok(seen.every((x) => !x.includes("hunter22") && x.includes("https://github.com/acme/app.git"))); assert.match(seen[1], /gh auth git-credential/);
});

test("without GitHub: the earlier copy for two weeks, then this computer, and the report says so", async () => {
  const h = hub("acme/app", app("15.0.0")); h.merge(app("15.5.0"));
  let [s] = await findSources([h.clone], down); assert.ok(s.stuck); assert.equal(s.id, "computer"); assert.match(s.say, /^this computer, because GitHub could not be reached, or gave no access$/);
  await findSources([h.clone], get); [s] = await findSources([h.clone], down);
  assert.equal(s.stuck, undefined); assert.match(s.say, /^GitHub main at [0-9a-f]{7}, as read on 20\d\d-\d\d-\d\d, because GitHub could not be reached/); assert.deepEqual(versions(readRepo(h.clone, s.parts)), ["next@15.5.0"]);
  const note = join(DIR, "projects", readdirSync(join(DIR, "projects")).find((x) => x.endsWith(".json"))!), was = readJson(note)!;
  writeJson(note, { ...was, at: new Date(Date.now() - 15 * 864e5).toISOString() }); [s] = await findSources([h.clone], down); assert.ok(s.stuck); assert.deepEqual(s.parts, []);
  writeJson(note, { ready: false }); [s] = await findSources([h.clone], down); assert.ok(s.stuck, "a half finished copy is never used");
});

test("no GitHub address, no git, and a folder that isn't on the main branch: this computer", async () => {
  const h = hub("acme/app", app("15.0.0")), other = join(W, "other"), plain = join(W, "plain"); mkdirSync(other); sh(other, "init", "-q"); put(plain, app("14.0.0")); put(h.clone, { "sub/a.ts": "x" });
  const s = await findSources([other, plain, join(h.clone, "sub")], get);
  assert.deepEqual(s.map((x) => x.say), ["this computer, because it has no address on GitHub", "this computer, because it isn't in git", "this computer, because GitHub's main doesn't have this folder"]);
  assert.ok(s.every((x) => !x.stuck && x.id === "computer")); assert.deepEqual(versions(readRepo(plain, s[1].parts)), ["next@14.0.0"]);
});

test("the main branch is the one GitHub names, and a watched subfolder is read from the same place", async () => {
  const h = hub("acme/app", { "web/package-lock.json": lock("1.0.0"), "api/package-lock.json": lock("2.0.0", "koa") }, "app", "release/v1"); h.merge({ "web/package-lock.json": lock("1.1.0") });
  const web = join(h.clone, "web"), [s] = await findSources([web], get); assert.match(s.say, /^GitHub release\/v1 at /); assert.deepEqual(versions(readRepo(web, s.parts)), ["next@1.1.0"]);
});

test("a folder with several projects: each from its own GitHub, a second clone once, somebody else's project inside it and the rest from here", async () => {
  const a = hub("acme/a", app("15.0.0"), "all/a"); a.merge(app("15.5.0")); hub("acme/b", { "package-lock.json": lock("1.0.0", "koa") }, "all/a/plugins/b").merge({ "package-lock.json": lock("2.0.0", "koa") });
  const all = join(W, "all"); sh(W, "clone", "-q", a.clone, join(all, "old")); sh(join(all, "old"), "remote", "set-url", "origin", "https://github.com/Acme/A.git"); put(all, { "notes/package-lock.json": lock("3.0.0", "left") });
  const [s] = await findSources([all], get), r = readRepo(all, s.parts);
  assert.deepEqual(versions(r), ["koa@1.0.0", "left@3.0.0", "next@15.5.0"]); assert.equal(r.git, false);
  assert.match(s.say, /^a: GitHub main at \w+; a\/plugins\/b: this computer, because it is a separate project inside another one; old: the same project as a, so it is read once; everything else: this computer$/);
  assert.equal(readFileSync(placeOf(r, "a/package-lock.json"), "utf8"), lock("15.5.0")); assert.equal(placeOf(r, "notes/x"), join(all, "notes/x"));
  assert.ok(onceShared(s).has("npm:next@15.0.0"));
});

test("keys are also looked for in what only this computer has, not in a folder that is merely behind", async () => {
  const key = `const t = "${MADE["npm token"][0]}";\n`, h = hub("acme/app", { "src/a.ts": key, "src/b.ts": "ok" }); h.merge({ "src/a.ts": "clean" });
  const look = async () => { const [s] = await findSources([h.clone], get), extra = onlyHere(s); return checkSecrets([readRepo(h.clone, s.parts), ...(extra ? [extra] : [])]).map((f) => f.matches![0].file); };
  assert.deepEqual(await look(), []);
  put(h.clone, { "src/new.ts": key }); assert.deepEqual(await look(), ["src/new.ts"], "not added yet");
  sh(h.clone, "add", "-A"); assert.deepEqual(await look(), ["src/new.ts"], "added"); sh(h.clone, "commit", "-qm", "mine"); assert.deepEqual(await look(), ["src/new.ts"], "committed, not pushed");
  put(h.clone, { "src/b.ts": key }); assert.deepEqual((await look()).sort(), ["src/b.ts", "src/new.ts"], "changed");
});

test(".env files: one that GitHub has, and one that only this computer has and git would take along", async () => {
  const env = `API_SECRET=${MADE["npm token"][0]}\n`, h = hub("acme/app", { "a.ts": "x", ".gitignore": ".env.local\n" }), look = async () => { const [s] = await findSources([h.clone], get), extra = onlyHere(s); return [...checkEnv(readRepo(h.clone, s.parts)), ...(extra ? checkEnv(extra) : [])].map((f) => f.id.split(":").pop()); };
  put(h.clone, { ".env.local": env }); assert.deepEqual(await look(), [], "git leaves it out"); put(h.clone, { ".env": env }); assert.deepEqual(await look(), ["open"]);
  rmSync(join(h.clone, ".env")); h.merge({ ".env": env }); assert.deepEqual(await look(), ["shared"]);
});

test("two checks at once wait for each other, and a lock left behind is cleared", async () => {
  const h = hub("acme/app", app("15.0.0")), both = await Promise.all([get("https://github.com/acme/app.git"), get("https://github.com/acme/app.git")]); assert.ok(both.every((x) => x.ok && !x.value.late));
  const left = join(DIR, "projects", `${readdirSync(join(DIR, "projects")).find((x) => /^[0-9a-f]{16}$/.test(x))}.lock`), old = new Date(Date.now() - 11 * 60000); mkdirSync(left); utimesSync(left, old, old);
  const [s] = await findSources([h.clone], get); assert.match(s.say, /^GitHub main at [0-9a-f]{7}$/); assert.ok(!existsSync(left));
});

test("copies of projects that aren't watched any more are removed", async () => {
  hub("acme/a", app("1.0.0")); hub("acme/b", app("1.0.0")); await get("https://github.com/acme/a.git"); await get("https://github.com/acme/b.git"); assert.equal(readdirSync(join(DIR, "projects")).length, 4);
  dropCopies(["Acme/B"]); assert.equal(readdirSync(join(DIR, "projects")).length, 2); const c = await copyOf("https://github.com/acme/b.git", async () => ({ code: 1, out: "" })); assert.ok(c.ok);
});

// ---- The history

const day = (n: number) => `2027-01-0${n}T10:00:00.000Z`, P = "/w/app", KEY = "security:npm:next\0app", CODE = "secret:npm token\0app";
const base = { change: "y", outcome: "security", action: "review", checked_at: "2026-12-29", } as const, rating = { score: 80, why: ["w"] };
const next = (v: string): Finding => ({ ...base, rating, id: `security:npm:next@${v}`, check: "package", item: `next ${v}`, scopes: ["app"], advisory: { severity: "CRITICAL", listed: true } }), token: Finding = { ...base, rating, id: `secret:${P}:src/a.ts:npm token`, check: "code", item: "x" };
const seen = (n: number, id: string, fs: Finding[], locked: string[], more: { stuck?: boolean; shared?: string[] } = {}): Seen => ({ at: day(n), findings: fs, hidden: new Set(), cfg: { repos: [P], sites: [], clouds: [] }, repos: [{ name: "app", path: P, locked: locked.map((v) => ({ ecosystem: "npm", name: "next", version: v })) }], sources: [{ path: P, id, ...(more.stuck ? { stuck: true } : {}), shared: () => new Set((more.shared ?? []).map((v) => `npm:next@${v}`)) }] });
const HUB = "github:=acme/app/", none = (): History => ({ since: day(1), watch: VERSION, problems: {}, pulls: [] }), how = (h: History, k = KEY) => (h.problems[k]?.gone ? h.problems[k].how : h.problems[k] ? "open" : undefined);

test("starting to read GitHub makes no false fixes", () => {
  const { sources: _s, ...old } = seen(1, "computer", [next("15.0.0"), token], ["15.0.0"]), h = add(none(), old);
  const real = add(h, seen(2, HUB, [], ["15.5.0"], { shared: ["15.0.0"] })); assert.equal(how(real), "fixed"); assert.equal(how(real, CODE), "unclear", "nothing shows that GitHub ever had it");
  assert.equal(how(add(h, seen(2, HUB, [], ["15.5.0"]))), "unclear", "the old version was only on this computer");
  assert.equal(how(add(h, seen(2, HUB, [next("15.0.0")], ["15.0.0"]))), "open");
  const later = add(add(h, seen(2, HUB, [token], ["15.5.0"])), seen(3, HUB, [], ["15.5.0"])); assert.equal(how(later, CODE), "fixed", "the same place twice is a normal check");
});

test("reading another place isn't a problem that came back", () => {
  let h = add(none(), seen(1, "computer", [next("15.0.0")], ["15.0.0"])); h = add(h, seen(2, "computer", [], ["15.5.0"])); h = add(h, seen(3, HUB, [next("15.0.0")], ["15.0.0"]));
  assert.equal(how(h), "open"); assert.equal(h.problems[KEY].back, undefined);
  h = add(add(h, seen(4, HUB, [], ["15.5.0"])), seen(5, HUB, [next("15.0.0")], ["15.0.0"])); assert.equal(h.problems[KEY].back, 1);
});

test("when GitHub can't be read, the history of that project waits", () => {
  let h = add(none(), seen(1, HUB, [next("15.0.0")], ["15.0.0"])); h = add(h, seen(2, HUB, [], ["15.5.0"])); assert.equal(how(h), "fixed");
  h = add(h, seen(3, "computer", [next("15.0.0"), token], ["15.0.0"], { stuck: true })); assert.equal(how(h), "fixed", "an old folder reopens nothing"); assert.equal(how(h, CODE), undefined); assert.equal(h.sources![P], HUB);
  let open = add(none(), seen(1, HUB, [next("15.0.0")], ["15.0.0"])); open = add(open, seen(2, "computer", [], ["15.5.0"], { stuck: true })); assert.equal(how(open), "open", "a newer folder fixes nothing");
  assert.equal(how(add(open, seen(3, HUB, [], ["15.5.0"]))), "fixed");
});

test("where a project was read is in the report on this computer, never in the log", () => {
  const s = { at: day(1), findings: [], notes: [], firstRun: false, ignored: 0, sources: [{ project: "app", say: "GitHub main at abc1234" }] };
  assert.match(digest(s), /## Where your projects were read\n\n- app: GitHub main at abc1234/); assert.match(page(s, []), /<b>app<\/b>: GitHub main at abc1234/);
  const log = partOf(add(none(), seen(1, HUB, [next("15.0.0")], ["15.0.0"]))); assert.doesNotMatch(JSON.stringify(log) + logPage([log]), /acme|github:|abc1234/);
});

// ---- Fixes reach the history by themselves

const head = (url: string) => headOf(url, local, (repo) => [`file://${join(TOP, "hub", `${repo}.git`)}`]);
const MODELS: Retirement[] = [{ provider: "openai", model_id: "gpt-3.5-turbo-0301", shutdown_date: "2024-06-13", replacement_models: [], url: "https://x.test" }];
const rated = (fs: Finding[]) => fs.map((f) => ({ ...f, rating: { score: 60, why: ["old"] } }));
/** One check of the projects, as scan() does it: only the AI models and what is given. */
async function check(paths: string[], n: number, more: Finding[] = [], list = MODELS, got: Parameters<typeof findSources>[1] = get) {
  const sources = await findSources(paths, got), repos = sources.map((s) => readRepo(s.path, s.parts)), at = `2027-01-0${n}T10:00:00.000Z`;
  record({ at, began: at, findings: [...rated(checkModels(repos, list)), ...more], hidden: new Set(), cfg: { repos: paths, sites: [], clouds: [] }, repos, sources: sources.map((s) => ({ path: s.path, id: s.id, stuck: s.stuck, commits: s.commits, shared: () => onceShared(s) })) });
  await settleUnclear(sources.filter((s) => s.uses.length && !s.stuck).map((s) => s.path), (path, see) => lookBack(sources.find((s) => s.path === path)!, list, see));
  return loadHistory()!;
}
const call = (model: string) => ({ "a.ts": `ask({ model: "${model}" });\n` }), MODEL = "model:gpt-3.5-turbo-0301\0app", state = (h: History, k = MODEL) => (h.problems[k]?.gone ? h.problems[k].how : "open");

test("a merge on GitHub is noticed with one question, and only until it was checked", async () => {
  const h = hub("acme/app", call("gpt-3.5-turbo-0301")), other = hub("acme/other", { "a.ts": "1" });
  let now = await check([h.clone, other.clone], 1); assert.equal(state(now), "open"); assert.deepEqual([...withOpen(now)], ["app"], "nothing to fix in the other");
  calls.length = 0; assert.equal(await movedOn([h.clone], now.commits!, head), undefined); assert.equal(calls.length, 1); assert.match(calls[0], /ls-remote/);
  h.merge(call("gpt-9")); assert.equal(await movedOn([h.clone], now.commits!, head), "new");
  now = await check([h.clone, other.clone], 2); assert.equal(state(now), "fixed"); assert.equal(await movedOn([h.clone], now.commits!, head), undefined);
  assert.equal(await movedOn([h.clone], {}, async () => undefined), undefined, "GitHub doesn't answer");
  assert.equal(await movedOn([h.clone], {}, head), "new", "a history from before 0.21.0 has no commits");
});

test("what could not be looked for is looked for again", async () => {
  const h = hub("acme/app", call("gpt-3.5-turbo-0301")); await check([h.clone], 1); h.merge(call("gpt-9"));
  const failed: Finding = { id: "unknown:models", check: "api", item: "x", change: "x", outcome: "unknown", action: "review", checked_at: "2027-01-02" };
  let now = await check([h.clone], 2, [failed]); assert.equal(state(now), "open"); assert.equal(await movedOn([h.clone], now.commits!, head), "again");
  now = await check([h.clone], 3); assert.equal(state(now), "fixed"); assert.equal(await movedOn([h.clone], now.commits!, head), undefined);
});

test("a check without GitHub is made up for as soon as it answers", async () => {
  const h = hub("acme/app", call("gpt-3.5-turbo-0301")); await check([h.clone], 1); h.merge(call("gpt-9"));
  let now = await check([h.clone], 2, [], MODELS, down); assert.equal(state(now), "open"); assert.equal(await movedOn([h.clone], now.commits!, head), "again");
  now = await check([h.clone], 3); assert.equal(state(now), "fixed"); assert.equal(await movedOn([h.clone], now.commits!, head), undefined);
});

test("a fix in the same check as a new version of Watch counts, and a changed rule doesn't", async () => {
  const older = () => saveHistory({ ...loadHistory()!, watch: "0.1.0" }), h = hub("acme/app", { ...call("gpt-3.5-turbo-0301"), "b.ts": "1" });
  await check([h.clone], 1); older(); h.merge(call("gpt-9"));
  assert.equal(state(await check([h.clone], 2)), "fixed"); assert.ok(!existsSync(`${copyDir("acme/app")}.before`));
  h.merge(call("gpt-3.5-turbo-0301")); assert.equal(state(await check([h.clone], 3)), "open");
  // The list doesn't have the model any more. The project changed too, but not there.
  older(); h.merge({ "b.ts": "2" });
  const now = await check([h.clone], 4, [], []); assert.equal(state(now), "unclear"); assert.equal(now.problems[MODEL].asked, true, "asked once");
});

test("an entry that an earlier version left unclear is settled too, but not on a guess", async () => {
  const h = hub("acme/app", call("gpt-3.5-turbo-0301")); await check([h.clone], 1); h.merge(call("gpt-9")); await check([h.clone], 2);
  const old = loadHistory()!, unclear = { ...old.problems[MODEL], how: "unclear" as const }, never = { ...unclear, id: "model:gpt-4-0314" };
  saveHistory({ ...old, problems: { [MODEL]: unclear, "model:gpt-4-0314\0app": never } });
  const now = await check([h.clone], 3, [], [...MODELS, { ...MODELS[0], model_id: "gpt-4-0314" }]);
  assert.equal(state(now), "fixed"); assert.equal(now.problems[MODEL].gone, unclear.gone, "the day it went away stays");
  assert.equal(state(now, "model:gpt-4-0314\0app"), "unclear", "it was never on GitHub");
});
