import "./home.js";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { after, test } from "node:test";
import { auto, autoFix, candidates } from "../src/auto.js";
import type { Ran, Run } from "../src/fix.js";
import { page } from "../src/page.js";
import { loadAutos, loadConfig, saveAuto, saveConfig, saveScan, stateDir } from "../src/state.js";
import type { Finding } from "../src/types.js";

process.env.MAXME_WATCH_DIR = mkdtempSync(join(tmpdir(), "watch-auto-state-"));
const made: string[] = [process.env.MAXME_WATCH_DIR];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
const folder = () => { const d = realpathSync(mkdtempSync(join(tmpdir(), "watch-auto-"))); made.push(d); return d; };
const ok = (out = ""): Ran => ({ code: 0, out, missing: false, timedOut: false }), bad = (out = "broke"): Ran => ({ ...ok(out), code: 1 });
const git = (cwd: string, ...args: string[]) => { const r = spawnSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { cwd, encoding: "utf8" }); assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`); return r.stdout.trim(); };
const DAY = 864e5, ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
type Deps = Record<string, string>;
const manifest = (deps: Deps) => JSON.stringify({ name: "app", scripts: { test: "node t.js" }, dependencies: Object.fromEntries(Object.entries(deps).map(([n, v]) => [n, `^${v}`])) }, null, 2) + "\n";
const lock = (deps: Deps) => JSON.stringify({ lockfileVersion: 3, packages: { "": {}, ...Object.fromEntries(Object.entries(deps).map(([n, version]) => [`node_modules/${n}`, { version }])) } }, null, 2) + "\n";
const OLD: Deps = { left: "1.2.0", right: "3.0.0", small: "5.0.0" };

/** Real git, a pretend npm, gh and registry. */
function world(o: { deps?: Deps; findings?: Partial<Finding>[]; dates?: Record<string, string>; script?: (cwd: string) => Ran; gh?: (args: string[]) => Ran | undefined; on?: boolean } = {}) {
  for (const f of ["fixes.json", "auto.json", "auto.lock", "daily.json"]) rmSync(join(stateDir(), f), { force: true });
  const deps = o.deps ?? OLD, project = folder(), origin = folder(), name = basename(project);
  writeFileSync(join(project, "package.json"), manifest(deps)); writeFileSync(join(project, "package-lock.json"), lock(deps)); writeFileSync(join(project, "app.js"), "1\n");
  git(origin, "init", "-q", "--bare", "-b", "main"); git(project, "init", "-q", "-b", "main"); git(project, "config", "user.name", "T"); git(project, "config", "user.email", "t@example.com");
  git(project, "add", "-A"); git(project, "commit", "-q", "-m", "one"); git(project, "remote", "add", "origin", origin); git(project, "push", "-q", "origin", "main");
  const calls: { cmd: string; args: string[]; cwd: string; input?: string }[] = [], said: string[] = [];
  const run: Run = (cmd, args, cwd, input) => {
    calls.push({ cmd, args, cwd, input });
    if (cmd === "git") { const r = spawnSync("git", args, { cwd, encoding: "utf8", input: "" }); return { ...ok(args[0] === "remote" ? "https://github.com/acme/app.git" : r.stdout + r.stderr), code: r.status }; }
    if (cmd === "gh") return o.gh?.(args) ?? (args[0] === "repo" ? ok("PRIVATE\n") : args[1] === "list" ? ok("[]") : args[1] === "view" ? ok("OPEN\n") : ok("https://github.com/acme/app/pull/7\n"));
    if (args[0] === "install") { const j = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")).dependencies as Deps; writeFileSync(join(cwd, "package-lock.json"), lock(Object.fromEntries(Object.entries(j).map(([n, v]) => [n, v.replace("^", "")])))); return ok(); }
    if (args[0] === "run") return o.script?.(cwd) ?? ok();
    return ok();
  };
  const get = (async (u: string, i?: { body: string }) => {
    if (String(u).includes("registry.npmjs.org")) { const n = decodeURIComponent(String(u).split("/").pop()!), all = [deps[n], bump(deps[n] ?? "1.0.0")]; return new Response(JSON.stringify({ versions: Object.fromEntries(all.map((v) => [v, {}])), time: Object.fromEntries(all.map((v) => [v, o.dates?.[n] ?? ago(30)])) })); }
    return new Response(JSON.stringify({ results: (JSON.parse(i!.body) as { queries: unknown[] }).queries.map(() => ({})) }));
  }) as unknown as typeof fetch;
  const findings = (o.findings ?? [{ rating: { score: 80, why: [] } }, { rating: { score: 60, why: [] } }, { rating: { score: 20, why: [] } }]).map((x, i): Finding => { const n = Object.keys(deps)[i]; return { id: `security:npm:${n}@${deps[n]}`, check: "package", item: `${n} ${deps[n]}`, change: "high: bad", outcome: "security", action: "update", installed: deps[n], available: bump(deps[n]), scopes: [name], advisory: { severity: "HIGH", listed: true }, checked_at: "2026-12-29", ...x } as Finding; });
  saveConfig({ repos: [project], private: [], exclude: [], daily: false, waitDays: 7, tools: {}, vendors: [], sites: [], clouds: [], auto: o.on === false ? [] : [project] });
  saveScan({ at: new Date().toISOString(), findings, notes: [], firstRun: false, ignored: 0 });
  const go = (now?: number) => autoFix({ run, fetch: get, say: (s) => said.push(s), now: now ? () => now : undefined });
  const copies = () => (existsSync(join(stateDir(), "fixes")) ? readdirSync(join(stateDir(), "fixes")).filter((x) => x.startsWith(name.toLowerCase())) : []);
  return { project, origin, name, calls, said, go, findings, copies, run, get, created: () => calls.filter((c) => c.cmd === "gh" && c.args[1] === "create"), state: () => loadAutos()[project] };
}
const bump = (v: string) => v.replace(/\d+$/, (n) => String(Number(n) + 3));
const branches = (dir: string) => git(dir, "branch", "--list", "watch/*").replace(/[*+ ]/g, "");

test("auto: does nothing until a project is turned on", async () => {
  const w = world({ on: false });
  assert.equal(await w.go(), 0);
  assert.equal(w.calls.length, 0);
  saveConfig({ ...loadConfig(), auto: ["/somewhere/else"] });
  assert.equal(await w.go(), 0, "a project that isn't watched doesn't count");
  assert.equal(w.calls.length, 0);
});

test("auto: one pull request with all small updates, and the user's folder and main stay as they are", async () => {
  const w = world();
  writeFileSync(join(w.project, "app.js"), "half finished\n");
  assert.equal(await w.go(), 1);
  assert.equal(w.created().length, 1);
  const pr = w.created()[0], branch = branches(w.origin);
  assert.ok(pr.args.includes("Update 3 packages with known vulnerabilities"));
  assert.ok(!pr.args.includes("--draft"));
  assert.match(pr.input!, /\| left 1\.2\.0 \| 1\.2\.3 \|/); assert.match(pr.input!, /\| test \| passed \| passed \|/); assert.match(pr.input!, /Prepared automatically/);
  assert.deepEqual(JSON.parse(git(w.origin, "show", `${branch}:package.json`)).dependencies, { left: "^1.2.3", right: "^3.0.3", small: "^5.0.3" });
  assert.equal(readFileSync(join(w.project, "app.js"), "utf8"), "half finished\n");
  assert.equal(git(w.project, "symbolic-ref", "--short", "HEAD"), "main");
  assert.equal(git(w.origin, "rev-parse", "main"), git(w.project, "rev-parse", "main"));
  assert.ok(!w.calls.some((c) => c.args.includes("merge") || c.args.includes("--auto") || (c.args[0] === "push" && c.args.includes("--force"))), "it never merges");
  assert.ok(w.calls.filter((c) => c.cmd === "npm").every((c) => c.cwd.startsWith(join(stateDir(), "fixes"))), "nothing is installed in the user's folder");
  assert.equal(w.state().state, "opened");
  assert.match(readFileSync(join(stateDir(), "report.html"), "utf8"), /Automatic pull requests.*acme\/app\/pull\/7/s);
});

test("auto: an open pull request blocks a second one, a merged one doesn't, and nothing is tried twice", async () => {
  let state = "OPEN";
  const w = world({ gh: (a) => (a[1] === "view" && a[0] === "pr" ? ok(`A hint from gh\n${state}\n`) : undefined) });
  assert.equal(await w.go(), 1);
  assert.equal(await w.go(), 0); assert.match(w.said.at(-1)!, /still open/);
  state = "MERGED";
  assert.equal(await w.go(), 0); assert.match(w.said.at(-1)!, /nothing new/);
  assert.equal(w.created().length, 1); assert.deepEqual(w.copies(), []);
});

test("auto: when GitHub can't say whether the last one is open, it waits", async () => {
  const w = world({ gh: (a) => (a[0] === "pr" && a[1] === "view" ? bad() : undefined) });
  await w.go(); await w.go();
  assert.match(w.said.at(-1)!, /could not ask GitHub/); assert.equal(w.created().length, 1);
});

test("auto: a test that breaks means no pull request, no leftovers and no second try", async () => {
  const w = world({ script: (cwd) => (readFileSync(join(cwd, "package.json"), "utf8").includes("1.2.3") ? bad() : ok()) });
  assert.equal(await w.go(), 0);
  assert.match(w.state().say, /doesn't after: test/); assert.equal(w.state().state, "failed");
  assert.equal(w.created().length, 0); assert.equal(branches(w.origin), ""); assert.equal(branches(w.project), ""); assert.deepEqual(w.copies(), []);
  const n = w.calls.length;
  await w.go(); assert.equal(w.calls.length, n);
});

test("auto: a version from the last day waits, and is tried again later", async () => {
  const w = world({ dates: { left: ago(0.2), right: ago(0.2) } });
  assert.equal(await w.go(), 0);
  assert.equal(w.state().state, "later"); assert.match(w.state().say, /less than a day old/); assert.deepEqual(w.state().tried, []);
  assert.ok(!w.calls.some((c) => c.cmd === "npm"));
  const n = w.calls.length;
  await w.go(); assert.equal(w.calls.length, n, "not within 12 hours");
  await w.go(Date.now() + 13 * 36e5); assert.ok(w.calls.length > n);
});

test("auto: only low scores don't start one, and major, uncertain or malicious ones are never touched", async () => {
  const r = (score: number) => ({ rating: { score, why: [] } });
  const low = world({ findings: [r(50), r(50), r(20)] });
  assert.equal(await low.go(), 0); assert.equal(low.created().length, 0);
  const w = world({ findings: [{ ...r(90), available: "2.0.0" }, { ...r(90), confidence: "low" }, { ...r(100), action: "remove" }] });
  assert.deepEqual(candidates(w.project, w.findings, [w.project]), []);
  assert.deepEqual(candidates(low.project, low.findings, [low.project, `/other/${low.name}`]), [], "two projects with one name");
  assert.equal(await w.go(), 0); assert.equal(w.calls.length, 0);
});

test("auto: waits while an open pull request changes the same lock file, whatever its title says", async () => {
  let files = [{ path: "package-lock.json" }];
  const w = world({ gh: (a) => (a[1] === "list" ? ok(JSON.stringify([{ url: "https://github.com/acme/app/pull/3", files }])) : undefined) });
  assert.equal(await w.go(), 0);
  assert.equal(w.state().state, "later"); assert.match(w.state().say, /pull\/3/); assert.ok(!w.calls.some((c) => c.cmd === "npm")); assert.deepEqual(w.copies(), []); assert.equal(branches(w.project), "");
  files = [{ path: "README.md" }];
  assert.equal(await w.go(Date.now() + 13 * 36e5), 1);
  const blind = world({ gh: (a) => (a[1] === "list" ? bad() : undefined) });
  assert.equal(await blind.go(), 0); assert.match(blind.state().say, /which pull requests are open/);
});

test("auto: names the important ones that need a person, and says when nothing could be looked up", async () => {
  const w = world({ findings: [{ rating: { score: 80, why: [] } }, { rating: { score: 60, why: [] }, available: "4.0.0" }] });
  assert.equal(await w.go(), 1); assert.match(w.created()[0].input!, /right 3\.0\.0: 3\.0\.0 to 4\.0\.0 is a major update/);
  const none = world({ findings: [] });
  saveScan({ at: new Date().toISOString(), findings: [{ id: "unknown:osv", check: "package", item: "x", change: "x", outcome: "unknown", action: "review", checked_at: "" } as Finding], notes: [], firstRun: false, ignored: 0 });
  await none.go(); assert.match(none.said.at(-1)!, /could not be looked up/);
});

test("auto: packages that belong together move together", async () => {
  const w = world({ deps: { next: "16.1.0", "eslint-config-next": "16.1.0" }, findings: [{ rating: { score: 80, why: [] } }] });
  assert.equal(await w.go(), 1);
  assert.deepEqual(JSON.parse(git(w.origin, "show", `${branches(w.origin)}:package.json`)).dependencies, { next: "^16.1.3", "eslint-config-next": "^16.1.3" });
});

test("auto: without gh, or with an old check, nothing is started", async () => {
  const w = world({ gh: () => ({ ...bad(), missing: true }) });
  assert.equal(await w.go(), 0); assert.match(w.state().say, /gh tool/); assert.ok(!w.calls.some((c) => c.cmd === "npm"));
  const old = world();
  assert.equal(await old.go(Date.now() + 2 * DAY), 0); assert.match(old.said[0], /over a day old/); assert.equal(old.calls.length, 0);
});

test("auto: cleans up after a run that was cut off, and two never run at once", async () => {
  const w = world(), name = `${w.name.toLowerCase()}-packages-2026-01-01`, dir = join(stateDir(), "fixes", name);
  mkdirSync(dirname(dir), { recursive: true }); git(w.project, "worktree", "add", "-q", "-b", "watch/packages-2026-01-01", dir, "main");
  saveAuto(w.project, { at: ago(1), state: "running", say: "", tried: [], name, branch: "watch/packages-2026-01-01" });
  writeFileSync(join(stateDir(), "auto.lock"), JSON.stringify({ pid: process.pid }));
  assert.equal(await w.go(), 0); assert.match(w.said[0], /busy/); assert.ok(existsSync(dir));
  writeFileSync(join(stateDir(), "auto.lock"), JSON.stringify({ pid: 2 ** 22 + 7 }));
  assert.equal(await w.go(), 1); assert.ok(!existsSync(dir)); assert.ok(!branches(w.project).includes("2026-01-01")); assert.ok(!existsSync(join(stateDir(), "auto.lock")));
});

test("auto: on and off by command, for watched projects only", async () => {
  const w = world({ on: false }), said: string[] = [], set = (list: string[]) => saveConfig({ ...loadConfig(), auto: list }), call = (...a: string[]) => auto(a, (p) => p, set, { say: (s) => said.push(s) }), was = console.error;
  console.error = () => {};
  try {
    assert.equal(await call("on", "/not/watched"), 2); assert.equal(await call("on"), 2); assert.equal(await call("yes"), 2);
    git(w.project, "remote", "set-url", "origin", "https://example.com/x.git"); assert.equal(await call("on", w.project), 2, "not on GitHub");
    const bare = folder(); saveConfig({ ...loadConfig(), repos: [w.project, bare] }); assert.equal(await call("on", bare), 2, "not in git");
    git(w.project, "remote", "set-url", "origin", "git@github.com:acme/app.git");
  } finally { console.error = was; }
  assert.deepEqual(loadConfig().auto, []);
  await call(); assert.match(said.at(-1)!, /off everywhere/);
  await call("on", w.project); assert.deepEqual(loadConfig().auto, [w.project]); assert.match(said.at(-1)!, /You merge/);
  await call("off", w.project); assert.deepEqual(loadConfig().auto, []);
});

test("auto: what is written on the page is escaped", () => {
  const html = page({ at: new Date().toISOString(), findings: [], notes: [], firstRun: false, ignored: 0 }, [["<img>", { at: ago(0), state: "failed", say: "<script>", tried: [], pr: "javascript:alert(1)" }]]);
  assert.ok(!/<img>|<script>|javascript:/.test(html));
});
