import "./home.js";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { applyPackage, findChecks, fix, projects, route, setVersion, worse, goodVersion, type Ran, type Run } from "../src/fix.js";
import { saveConfig, saveScan, stateDir } from "../src/state.js";
import type { Finding } from "../src/types.js";

// The test files run side by side, so this one keeps its own state.
process.env.MAXME_WATCH_DIR = mkdtempSync(join(tmpdir(), "watch-fix-state-"));
const made: string[] = [process.env.MAXME_WATCH_DIR];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
function folder(files: Record<string, string>): string {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "watch-fix-"))); made.push(d);
  put(d, files);
  return d;
}
function put(d: string, files: Record<string, string>): void { for (const [f, body] of Object.entries(files)) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), body); } }
const cfg = { repos: [] as string[], private: [], exclude: [], daily: false, waitDays: 7, tools: {}, vendors: [], sites: [], clouds: [] };
const finding = (x: Partial<Finding>): Finding => ({ id: "x", check: "package", item: "x", change: "x", outcome: "security", action: "update", checked_at: "2026-12-28", ...x });
const vulnerable = (repo: string, more: Partial<Finding> = {}) => finding({ id: "security:npm:left@1.2.0", item: "left 1.2.0", change: "high: bad", installed: "1.2.0", available: "1.2.3", scopes: [repo, "secret-other-project"], ...more });
const ok = (out = ""): Ran => ({ code: 0, out, missing: false, timedOut: false }), bad = (out = "broke"): Ran => ({ ...ok(out), code: 1 });
const git = (cwd: string, ...args: string[]) => { const r = spawnSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { cwd, encoding: "utf8" }); assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`); return r.stdout.trim(); };
const manifest = (range: string, scripts: Record<string, string> = { test: "node t.js", lint: "eslint ." }) => JSON.stringify({ name: "app", scripts, dependencies: { left: range, other: "^2.0.0" } }, null, 2) + "\n";
const lock = (version: string) => JSON.stringify({ lockfileVersion: 3, packages: { "": {}, "node_modules/left": { version }, "node_modules/other": { version: "2.0.0", dependencies: { left: "^1.0.0" } } } }, null, 2) + "\n";

/** npm and osv.dev, for one package. */
const registry = (versions: Record<string, { deprecated?: string }>, unsafe: string[] = []) => (async (u: string, i?: { body: string }) => {
  if (String(u).includes("registry.npmjs.org")) return new Response(JSON.stringify({ versions }));
  if (!String(u).includes("querybatch")) return new Response(JSON.stringify({ id: "GHSA-1" }));
  return new Response(JSON.stringify({ results: (JSON.parse(i!.body) as { queries: { version: string }[] }).queries.map((q) => (unsafe.includes(q.version) ? { vulns: [{ id: "GHSA-1" }] } : {})) }));
}) as unknown as typeof fetch;

/** A project with an origin that looks like GitHub, a pretend npm, and a pretend gh. Git is real. */
function world(o: { files?: Record<string, string>; script?: (name: string, cwd: string) => Ran; visibility?: string; me?: string; /** What an action's repository answers. */ refs?: string; npm?: (args: string[], cwd: string) => Ran | undefined } = {}) {
  const project = folder({ "package.json": manifest("^1.2.0"), "package-lock.json": lock("1.2.0"), "app.js": "1\n", ...o.files }), origin = folder({});
  git(origin, "init", "-q", "--bare", "-b", "main");
  git(project, "init", "-q", "-b", "main"); git(project, "config", "user.name", "T"); git(project, "config", "user.email", "t@example.com");
  git(project, "add", "-A"); git(project, "commit", "-q", "-m", "one"); git(project, "remote", "add", "origin", origin); git(project, "push", "-q", "origin", "main");
  const calls: { cmd: string; args: string[]; input?: string }[] = [], said: string[] = [];
  const run: Run = (cmd, args, cwd, input, shell) => {
    calls.push({ cmd, args, input });
    if (cmd === "git" && args[0] === "ls-remote" && args.at(-1)!.startsWith("https://")) return ok(o.refs);
    if (cmd === "git") {
      const r = spawnSync("git", args, { cwd, encoding: "utf8", input: "" });
      return { ...ok(args[0] === "remote" ? "https://github.com/acme/app.git" : r.stdout + r.stderr), code: r.status };
    }
    if (cmd === "gh" && args[0] === "api") return ok(o.me ?? "123+me@users.noreply.github.com");
    if (cmd === "gh") return args[0] === "repo" ? ok(`${o.visibility ?? "PRIVATE"}\n`) : args[1] === "list" ? ok("[]") : ok("https://github.com/acme/app/pull/7\n");
    if (shell) return ok();
    const special = o.npm?.(args, cwd);
    if (special) return special;
    if (args[0] === "install") { const v = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")).dependencies.left.replace("^", ""); if (/^1\.2\.3$/.test(v)) writeFileSync(join(cwd, "package-lock.json"), lock(v)); return ok(); }
    if (args[0] === "run") { writeFileSync(join(cwd, "made-by-checks.txt"), "x"); return o.script?.(args[1], cwd) ?? ok(); }
    return ok();
  };
  const fetchOk = registry({ "1.2.0": {}, "1.2.3": {} });
  saveConfig({ ...cfg, repos: [project] });
  rmSync(join(stateDir(), "fixes.json"), { force: true });
  const go = async (args: string[], f = fetchOk) => { const errors: string[] = [], was = console.error; console.error = (s: string) => { errors.push(String(s)); }; try { const code = await fix(args, { run, fetch: f, say: (s) => said.push(s) }); return { code, error: errors.join("\n") }; } finally { console.error = was; } };
  const found = (f: Finding) => saveScan({ at: new Date().toISOString(), findings: [f], notes: [], firstRun: false, ignored: 0 });
  const name = project.split("/").pop()!;
  found(vulnerable(name));
  return { project, origin, calls, said, go, found, name, copy: join(stateDir(), "fixes") };
}
const lastPr = (w: ReturnType<typeof world>) => w.calls.filter((c) => c.cmd === "gh" && c.args[1] === "create").at(-1);

test("fix: only small package updates are done without asking", () => {
  assert.equal(route(vulnerable("a")).kind, "package");
  assert.equal(route(vulnerable("a", { available: "2.0.0" })).kind, "hand");
  assert.equal(route(vulnerable("a", { available: undefined })).kind, "hand");
  assert.equal(route(vulnerable("a", { action: "remove" })).kind, "hand");
  assert.equal(route(finding({ id: "login:/p/a:admin", check: "code" })).kind, "hand");
  assert.equal(route(finding({ id: "secret:/p/a:x.ts:npm token", check: "code" })).kind, "hand");
  assert.equal(route(finding({ id: "site:acme.com", check: "site", outcome: "notice" })).kind, "hand");
  for (const f of [finding({ check: "tooling" }), finding({ outcome: "unknown" }), finding({ id: "samples:a", outcome: "notice" })]) assert.equal(route(f).kind, "no");
  assert.deepEqual(route(finding({ id: "security:npm:@a/b@1.0.0", available: "1.0.1" })).name, "@a/b");
});

test("fix: a finding in several projects needs a choice, and only watched projects count", () => {
  assert.deepEqual(projects(vulnerable("a"), ["/x/a", "/y/b"]), ["/x/a"]);
  assert.deepEqual(projects(vulnerable("a"), ["/x/a", "/y/a"]), ["/x/a", "/y/a"]);
  assert.deepEqual(projects(vulnerable("a"), ["/x/a", "/y/a"], "/y/a"), ["/y/a"]);
  assert.deepEqual(projects(vulnerable("a"), ["/x/a"], "/z"), []);
  assert.deepEqual(projects(finding({ id: "secret:/x/a:f.ts:npm token" }), ["/x/a", "/x/ab"]), ["/x/a"]);
});

test("fix: changes one version in package.json and nothing else", () => {
  const body = '{\n\t"peerDependencies": { "left": "^1.2.0" },\n\t"devDependencies": { "left": "~1.2.0", "left-pad": "1.2.0" }\n}\n';
  assert.equal(setVersion(body, "left", (r) => r.replace("1.2.0", "1.2.3")), body.replace("~1.2.0", "~1.2.3"));
});

test("fix: finds the project's checks, and never one that could deploy or change a database", () => {
  const d = folder({ "package.json": JSON.stringify({ scripts: { test: "vitest run", build: "npm run db && next build", db: "prisma migrate deploy", lint: "eslint", prelint: "echo hi", typecheck: "tsc" } }), "package-lock.json": "{}", "web/package.json": JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1', build: "vite build" } }) });
  const r = findChecks(d, ["package.json", "package-lock.json", "web/package.json"], ["web/src/a.ts"]);
  assert.deepEqual(r.checks.map((c) => c.label).sort(), ["lint", "test", "typecheck", "web: build"]);
  assert.match(r.skipped.join(), /^build/);
  assert.deepEqual(r.installs.map((c) => c.cmd.slice(0, 2).join(" ")), ["npm ci"]);
});

test("fix: a range it doesn't understand, or a parent that holds the old version, is left for a person", () => {
  const files = ["package.json", "package-lock.json"], r = route(vulnerable("a"));
  assert.match(applyPackage(folder({ "package.json": manifest(">=1 <2"), "package-lock.json": lock("1.2.0") }), files, r, () => ok())!, /won't change/);
  assert.match(applyPackage(folder({ "package.json": '{"dependencies":{}}', "package-lock.json": lock("1.2.0") }), files, r, () => ok())!, /still hold left at 1\.2\.0: other 2\.0\.0 wants \^1\.0\.0/);
  assert.match(applyPackage(folder({ "package.json": manifest("^1.2.0"), "package-lock.json": lock("1.2.0") }), files, r, () => ({ ...ok(), code: null, missing: true }))!, /not installed/);
});

test("fix: Python requirements keep everything but the version", () => {
  const d = folder({ "requirements.txt": "Left_Pad[x]==1.2.0  # why\nleft-pad-more==1.2.0\n" });
  assert.equal(applyPackage(d, ["requirements.txt"], { kind: "package", why: "", ecosystem: "PyPI", name: "left-pad", from: "1.2.0", to: "1.2.3" }, () => ok()), null);
  assert.equal(readFileSync(join(d, "requirements.txt"), "utf8"), "Left_Pad[x]==1.2.3  # why\nleft-pad-more==1.2.0\n");
});

test("fix: from finding to pull request, without touching the user's folder", async () => {
  const w = world();
  writeFileSync(join(w.project, "app.js"), "half finished\n");
  assert.equal((await w.go(["start", "1"])).code, 0);
  assert.equal((await w.go(["pr"])).code, 1, "not before the test");
  assert.equal((await w.go(["test"])).code, 0);
  assert.equal(git(w.project, "ls-remote", "origin").includes("watch/"), false, "nothing is pushed before pr");
  assert.equal((await w.go(["pr"])).code, 0);

  assert.equal(readFileSync(join(w.project, "app.js"), "utf8"), "half finished\n");
  assert.equal(git(w.project, "symbolic-ref", "--short", "HEAD"), "main");
  assert.deepEqual(git(w.project, "diff", "--name-only", "main", "watch/left-1.2.3").split("\n"), ["package-lock.json", "package.json"], "files made by the checks stay out");
  assert.match(git(w.project, "show", "watch/left-1.2.3:package.json"), /"left": "\^1\.2\.3"/);
  assert.equal(git(w.origin, "rev-parse", "main"), git(w.project, "rev-parse", "main"));
  const pr = lastPr(w)!;
  assert.ok(!pr.args.includes("--draft"));
  assert.match(pr.input!, /\| test \| passed \| passed \|/);
  assert.ok(!pr.input!.includes("secret-other-project"), "other projects are never named");
  assert.ok(!w.calls.some((c) => c.args.includes("merge") || c.args.includes("--force") && c.args[0] === "push"));

  assert.equal((await w.go(["drop"])).code, 0);
  assert.ok(!existsSync(join(w.copy, `${w.name}-left-1.2.3`.toLowerCase())));
  assert.ok(git(w.project, "branch", "--list", "watch/*"));
});

test("fix: a check that breaks stops the pull request, and one that was broken before doesn't", async () => {
  const w = world({ script: (s, cwd) => (s === "lint" ? bad() : readFileSync(join(cwd, "package.json"), "utf8").includes("1.2.3") ? bad() : ok()) });
  await w.go(["start", "1"]);
  assert.equal((await w.go(["test"])).code, 1);
  const r = await w.go(["pr"]);
  assert.equal(r.code, 1); assert.match(r.error, /doesn't now: test\./);
  assert.ok(!lastPr(w)); assert.ok(!git(w.project, "ls-remote", "origin").includes("watch/"));
  assert.deepEqual(worse({ a: "failed", b: "passed" }, { a: "failed", b: "timed out" }), ["b"]);
});

test("fix: a change after the test has to be tested again", async () => {
  const w = world();
  await w.go(["start", "1"]); await w.go(["test"]);
  put(join(w.copy, `${w.name}-left-1.2.3`.toLowerCase()), { "app.js": "2\n" });
  assert.match((await w.go(["pr"])).error, /changed after the test/);
  await w.go(["test"]);
  assert.equal((await w.go(["pr"])).code, 0);
});

test("fix: nothing is installed when the new versions are malicious or can't be looked up", async () => {
  const w = world(), offline = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
  await w.go(["start", "1"]);
  const before = w.calls.filter((c) => c.args[0] === "ci").length;
  assert.match((await w.go(["test"], offline)).error, /Nothing was installed/);
  const evil = (async (u: string) => new Response(JSON.stringify(String(u).includes("querybatch") ? { results: [{ vulns: [{ id: "MAL-1" }] }] } : { id: "MAL-1" }))) as unknown as typeof fetch;
  assert.match((await w.go(["test"], evil)).error, /malicious/);
  assert.equal(w.calls.filter((c) => c.args[0] === "ci").length, before);
  assert.equal((await w.go(["pr"])).code, 1);
});

test("fix: already solved on the shared branch, so nothing is left behind", async () => {
  const w = world({ files: { "package-lock.json": lock("1.2.3") } });
  put(w.project, { "package-lock.json": lock("1.2.0") });
  const r = await w.go(["start", "1"]);
  assert.match(r.error, /doesn't have this problem/);
  assert.equal(git(w.project, "worktree", "list").split("\n").length, 1);
  assert.equal(git(w.project, "branch", "--list", "watch/*"), "");
});

test("fix: a login problem in a public project is never pushed, and in a private one it is a draft", async () => {
  for (const visibility of ["PUBLIC", "PRIVATE"]) {
    const w = world({ visibility, files: { "login.js": 'const who = cookies().get("admin_session")?.value;\nif (who) enter();\n' } });
    w.found(finding({ id: `login:${w.project}:admin_session`, check: "code", item: "login cookie admin_session in app", action: "review", matches: [{ repo: w.name, file: "login.js", line: 1, kind: "live" }] }));
    assert.equal((await w.go(["start", "1"])).code, 0);
    assert.equal((await w.go(["test"])).code, 1, "nothing changed yet");
    const at = git(w.project, "worktree", "list", "--porcelain").match(/worktree (.*fixes.*)/)![1];
    put(at, { "login.js": 'const who = verify(cookies().get("admin_session")?.value);\nif (who) enter();\n' });
    assert.equal((await w.go(["test"])).code, 0);
    assert.equal((await w.go(["pr"])).code, 1, "needs a title");
    assert.equal((await w.go(["pr", "--title", "Check the admin cookie"])).code, 0);
    assert.equal(git(w.project, "ls-remote", "origin").includes("watch/"), visibility === "PRIVATE");
    assert.equal(lastPr(w)?.args.includes("--draft"), visibility === "PRIVATE" ? true : undefined);
  }
});

test("fix: a key in the change stops it before a commit", async () => {
  const w = world();
  await w.go(["start", "1"]);
  put(join(w.copy, `${w.name}-left-1.2.3`.toLowerCase()), { "app.js": `x("ghp_${"q7Zr2LmX9vKtB4wNsH8cJdF3gYpR6aQe5uTiW1oE".slice(0, 36)}")\n` });
  await w.go(["test"]);
  const r = await w.go(["pr"]);
  assert.match(r.error, /real key/);
  assert.equal(git(w.project, "rev-parse", "watch/left-1.2.3"), git(w.project, "rev-parse", "main"));
});

test("fix: a malicious package is never installed to see what worked before", async () => {
  const w = world();
  w.found(vulnerable(w.name, { action: "remove", available: undefined }));
  assert.equal((await w.go(["start", "1"])).code, 0);
  assert.ok(!w.calls.some((c) => c.cmd === "npm"));
});

test("fix: a damaged copy never leads git to a folder above it", async () => {
  const w = world();
  await w.go(["start", "1"]);
  git(stateDir(), "init", "-q"); put(stateDir(), { "precious.txt": "x" });
  try {
    rmSync(join(w.copy, `${w.name}-left-1.2.3`.toLowerCase(), ".git"));
    for (const c of ["test", "pr", "drop"]) assert.match((await w.go([c])).error, /missing or damaged/);
    assert.ok(existsSync(join(stateDir(), "precious.txt")));
    assert.equal(git(stateDir(), "ls-files"), "");
  } finally { rmSync(join(stateDir(), ".git"), { recursive: true, force: true }); }
});

test("fix: skips a fixed version that is withdrawn or has a problem of its own", async () => {
  const at = async (get: typeof fetch) => goodVersion(vulnerable("a"), get);
  assert.equal((await at(registry({ "1.2.3": {}, "1.2.4": {} }))).finding.available, "1.2.3");
  const r = await at(registry({ "2.0.0": {}, "1.2.5": {}, "1.2.3": { deprecated: "Bad release" }, "1.2.4": {}, "1.2.6": {}, "1.2.5-beta.1": {} }, ["1.2.4"]));
  assert.equal(r.finding.available, "1.2.5"); assert.match(r.why!, /withdrawn/);
  const none = await at(registry({ "1.2.3": {}, "2.0.0": {} }, ["1.2.3"]));
  assert.equal(route(none.finding).kind, "hand");
  await assert.rejects(at((async () => { throw new Error("offline"); }) as unknown as typeof fetch), /Could not look up/);
});

test("fix: a public project never gets an email address it didn't have", async () => {
  for (const [visibility, me, email] of [["PUBLIC", undefined, "123+me@users.noreply.github.com"], ["PRIVATE", undefined, "work@corp.example"], ["PUBLIC", "", null]] as const) {
    const w = world({ visibility, me });
    git(w.project, "config", "user.email", "work@corp.example");
    await w.go(["start", "1"]); await w.go(["test"]);
    const r = await w.go(["pr"]);
    if (email) { assert.equal(r.code, 0); assert.equal(git(w.project, "log", "-1", "--format=%ae %ce", "watch/left-1.2.3"), `${email} ${email}`); }
    else { assert.match(r.error, /no-reply address/); assert.equal(git(w.project, "rev-parse", "watch/left-1.2.3"), git(w.project, "rev-parse", "main")); assert.ok(!lastPr(w)); }
  }
});

test("fix: outside GitHub Actions get their commit, through to the pull request", async () => {
  const sha = "a".repeat(40), at = ".github/workflows/ci.yml", flow = "on: push\njobs:\n  a:\n    steps:\n      - uses: acme/tool@v4\n      - uses: acme/tool@main\n";
  const w = world({ files: { [at]: flow }, refs: `${sha}\trefs/tags/v4\n${"b".repeat(40)}\trefs/heads/main\n`, visibility: "PUBLIC" });
  w.found(finding({ id: `workflow:${w.project}:unpinned`, check: "code", item: "GitHub Actions in app", outcome: "notice", action: "review", entries: ["acme/tool@main", "acme/tool@v4"], matches: [{ repo: w.name, file: at, line: 5, kind: "config" }] }));
  await w.go(["plan", "1"]); assert.match(w.said.at(-1)!, /Go ahead/);
  assert.equal((await w.go(["start", "1"])).code, 0); assert.match(w.said.join("\n"), /Left as it is: acme\/tool@main: it follows a branch/);
  assert.equal((await w.go(["test"])).code, 0); assert.equal((await w.go(["pr"])).code, 0);
  const pr = lastPr(w)!, title = pr.args[pr.args.indexOf("--title") + 1];
  assert.equal(title, "Fix the versions of outside GitHub Actions"); assert.ok(!pr.args.includes("--draft"));
  assert.match(pr.input!, /acme\/tool@v4: v4, commit aaaaaaaaaaaa/); assert.match(pr.input!, /Left as they are:\n\n- acme\/tool@main/);
  assert.equal(readFileSync(join(w.project, at), "utf8"), flow, "the person's own folder stays as it was");
});

test("fix: when every action needs a decision, nothing is left behind", async () => {
  const w = world({ files: { ".github/workflows/ci.yml": "on: push\njobs:\n  a:\n    steps:\n      - uses: acme/tool@main\n" }, refs: `${"b".repeat(40)}\trefs/heads/main\n` });
  w.found(finding({ id: `workflow:${w.project}:unpinned`, check: "code", item: "GitHub Actions in app", outcome: "notice", action: "review" }));
  assert.match((await w.go(["start", "1"])).error, /changed nothing/);
  assert.equal(git(w.project, "branch", "--list", "watch/*"), "");
});

test("fix: a waiting time belongs to the projects that the finding names", () => {
  const f = finding({ id: "waiting:packages", outcome: "notice", entries: ["a (npm): no waiting time is set", "b/web (pnpm): x"] });
  assert.deepEqual(projects(f, ["/x/a", "/x/ab", "/y/b"]), ["/x/a", "/y/b"]);
});
