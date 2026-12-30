import "./home.js";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, beforeEach, test } from "node:test";
import { firstResult, offer, suggest, suggestText } from "../src/first.js";
import { canOpen, fix, type Ran, type Run } from "../src/fix.js";
import { page } from "../src/page.js";
import { digest } from "../src/report.js";
import { claudeDir, claudeJson, saveConfig, saveScan, stateDir, type Scan } from "../src/state.js";
import type { Finding } from "../src/types.js";

// The test files run side by side, so this one keeps its own home.
const home = process.env.HOME = process.env.USERPROFILE = realpathSync(mkdtempSync(join(tmpdir(), "watch-first-")));
process.env.CLAUDE_CONFIG_DIR = join(home, ".claude");
process.env.MAXME_WATCH_DIR = join(home, ".maxme-watch");
after(() => rmSync(home, { recursive: true, force: true }));
const cfg = { repos: [] as string[], private: [], exclude: [] as string[], daily: false, waitDays: 7, tools: {}, vendors: [], sites: [], clouds: [] };
beforeEach(() => { for (const d of [stateDir(), claudeDir(), join(home, "code")]) rmSync(d, { recursive: true, force: true }); });

/** A project Claude Code was used in, `days` ago. */
function project(name: string, days: number, git = true): string {
  const p = join(home, "code", name), chats = join(claudeDir(), "projects", p.replace(/[^A-Za-z0-9]/g, "-")), at = new Date(Date.now() - days * 864e5);
  mkdirSync(git ? join(p, ".git") : p, { recursive: true }); mkdirSync(chats, { recursive: true });
  writeFileSync(join(chats, "a.jsonl"), "{}"); utimesSync(join(chats, "a.jsonl"), at, at);
  return p;
}
const claudeKnows = (...folders: string[]) => { mkdirSync(claudeDir(), { recursive: true }); writeFileSync(claudeJson(), JSON.stringify({ projects: Object.fromEntries(folders.map((f) => [f, {}])) })); };
const finding = (id: string, score: number, more: Partial<Finding> = {}): Finding => ({ id, check: "code", item: id, change: "a problem", outcome: "security", action: "review", checked_at: "2026-12-30", rating: { score, why: ["x"] }, ...more } as Finding);
const pack = (name: string, score: number, more: Partial<Finding> = {}) => finding(`security:npm:${name}@1.0.0`, score, { check: "package", item: `${name} 1.0.0`, installed: "1.0.0", available: "1.0.1", scopes: ["app"], action: "update", ...more });
const update = (name: string) => finding(`update:cli:${name}`, 10, { check: "tooling", outcome: "update", item: `command-line tool ${name}` });
const scan = (...findings: Finding[]): Scan => ({ at: "2026-12-30T00:00:00Z", findings, notes: [], firstRun: true, ignored: 0 });
const lookupFailed = finding("unknown:osv", 0, { rating: undefined, outcome: "unknown", item: "known vulnerabilities", change: "Not checked: osv.dev could not be reached" });

test("1. no projects: nothing is suggested, and the user is asked", () => {
  claudeKnows();
  assert.deepEqual(suggest(home), { folders: [], here: undefined, blind: false, crowded: 0 });
  assert.match(suggestText(suggest(home)), /Ask the user for a folder/);
  assert.match(firstResult(scan(update("gh")), 0).join("\n"), /No project is watched yet[\s\S]*Nothing urgent found there\.[\s\S]*Ordinary updates: 1\./);
});

test("2. one project: a folder inside it counts as the project", () => {
  const p = project("app", 1);
  mkdirSync(join(p, "src"));
  claudeKnows(p, join(p, "src"));
  assert.deepEqual(suggest(join(p, "src")), { folders: [p], here: p, blind: false, crowded: 0 });
  assert.match(suggestText(suggest(p)), /^- ~\/code\/app \(current project\)$/m);
});

test("3. twelve projects: the current one, then the three used last", () => {
  const all = Array.from({ length: 12 }, (_, i) => project(`p${i}`, i + 1));
  claudeKnows(...[...all].reverse());
  assert.deepEqual(suggest(all[9]).folders, [all[9], all[0], all[1], all[2]]);
  saveConfig({ ...cfg, repos: [all[0]], exclude: [all[1]] });
  assert.deepEqual(suggest(home).folders, all.slice(2, 6), "without watched and excluded ones");
});

test("what isn't a project is never suggested", () => {
  const p = project("app", 1), plain = project("notes", 1, false), copy = project("copy", 1, false), gone = join(home, "code", "gone"), odd = project("odd\u200bname", 1);
  writeFileSync(join(copy, ".git"), "gitdir: elsewhere"); writeFileSync(join(copy, "package.json"), "{}");
  const site = project("site", 2, false); writeFileSync(join(site, "index.html"), "");
  claudeKnows(home, "/", "relative", gone, plain, copy, odd, join(claudeDir(), "projects"), site, p);
  assert.deepEqual(suggest(home).folders, [p, site]);
  assert.ok(!suggest("/").here);
});

test("4 and 5. Claude Code's list is missing, broken or different: only the current project, and it says so", () => {
  const p = project("app", 1);
  mkdirSync(claudeDir(), { recursive: true });
  for (const text of [null, "{ broken", "[]", '{"projects":["a"]}', '{"other":1}']) {
    rmSync(claudeJson(), { force: true });
    if (text !== null) writeFileSync(claudeJson(), text);
    assert.deepEqual(suggest(p), { folders: [p], here: p, blind: true, crowded: 0 }, String(text));
  }
  assert.match(suggestText(suggest(p)), /could not be read, so there may be more/);
});

test("6. nothing wrong: it says so, and offers no fix", () => {
  const text = firstResult(scan(update("gh"), update("bun")), 1).join("\n");
  assert.match(text, /Nothing urgent found\./);
  assert.match(text, /Ordinary updates: 2\./);
  assert.doesNotMatch(text, /First fix|could not be/i);
});

test("7. a lookup failed: never reads as good news", () => {
  const text = firstResult(scan(lookupFailed), 1).join("\n");
  assert.match(text, /doesn't mean all is well/);
  assert.match(text, /Could not be checked: 1\. known vulnerabilities/);
  assert.doesNotMatch(text, /Nothing urgent found/);
  assert.match(firstResult(scan(pack("left", 70), lookupFailed), 1).join("\n"), /Could not be checked: 1\./, "also next to a real problem");
});

test("at most three problems, one of each kind in a project, and the first fix is one Watch can make itself", () => {
  const s = scan(finding("secret:/x/app:a.js:1", 90), finding("env:/x/app:.env:shared", 80), pack("left", 75), pack("right", 85, { available: "2.0.0" }), finding("login:/x/app:user", 60), finding("route:/x/app:api", 60), update("gh"));
  const text = firstResult(s, 1).join("\n");
  assert.equal(text.match(/^\d\. Finding/gm)?.length, 3);
  assert.match(text, /^1\. Finding 1, Critical.*\(same kind here: finding 2\)$/m);
  assert.match(text, /^2\. Finding 4, .*\(same kind here: finding 3\)$/m);
  assert.match(text, /The user types: \/maxwatch:fix 3$/m, "not the key, and not the major update");
  assert.match(text, /Ordinary updates: 1\. Other findings: 1\./);
  assert.match(digest(s), /## First result/);
  assert.doesNotMatch(digest({ ...s, firstRun: false }), /## First result/);
});

test("8 and 9. gh is missing or signed out: said before a fix starts", () => {
  const ran = (x: Partial<Ran>): Ran => ({ code: 0, out: "", missing: false, timedOut: false, ...x });
  const go = (gh: Partial<Ran>, url = "https://github.com/acme/app.git"): Run => (cmd) => (cmd === "gh" ? ran(gh) : ran(url ? { out: url } : { code: 1 }));
  assert.match(canOpen("/x", go({ code: null, missing: true })), /not yet\..*not installed/);
  assert.match(canOpen("/x", go({ code: 4 })), /not yet\..*signed out/);
  assert.match(canOpen("/x", go({ out: "PRIVATE" })), /^Pull request: yes/);
  assert.match(canOpen("/x", go({}, "https://gitlab.com/a/b.git")), /no origin on github/);
  assert.match(canOpen("/x", go({}, "")), /no origin on github/);
});

test("the offer of the first check goes to Claude too, three times at most, and only to a person's new session", () => {
  const start = (source: string | undefined, env: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, [resolve("node_modules/tsx/dist/cli.mjs"), "src/cli.ts", "session-start"], { encoding: "utf8", input: JSON.stringify({ cwd: home, source }), env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_CODE_REMOTE: "", ...env } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  assert.equal(start("resume"), "");
  assert.equal(start("startup", { CLAUDE_CODE_ENTRYPOINT: "sdk-cli" }), "");
  assert.ok(!existsSync(join(stateDir(), "first.json")), "those don't count");
  const said = JSON.parse(start("startup"));
  assert.match(said.systemMessage, /hasn't checked your setup yet/);
  assert.equal(said.hookSpecificOutput.hookEventName, "SessionStart");
  assert.match(said.hookSpecificOutput.additionalContext, /Don't start it without a yes/);
  assert.ok(offer()); assert.ok(offer()); assert.equal(offer(), null);
  assert.equal(start("startup"), "");
});

test("the skills use commands that exist, and Claude may list suggestions but not add a project unasked", () => {
  const skill = readFileSync("plugin/skills/check/SKILL.md", "utf8"), allowed = skill.match(/^allowed-tools: (.*)$/m)![1];
  assert.match(allowed, /watch\.mjs" suggest\)/);
  assert.doesNotMatch(allowed, / (?:add|daily|fix)\b/);
});

test("a folder that holds projects: up to three are suggested, more only get a note", () => {
  const holder = project("client", 1, false), other = project("app", 2);
  const inner = ["web", "api"].map((n) => { mkdirSync(join(holder, n, ".git"), { recursive: true }); return join(holder, n); });
  mkdirSync(join(holder, "notes")); mkdirSync(join(holder, ".hidden", ".git"), { recursive: true });
  inner.forEach((p, i) => { const f = join(p, ".git", "HEAD"), at = new Date(Date.now() - (2 - i) * 1e6); writeFileSync(f, "x"); utimesSync(f, at, at); });
  claudeKnows(other, holder);
  assert.deepEqual(suggest(home), { folders: [inner[1], inner[0], other], here: undefined, blind: false, crowded: 0 });
  assert.deepEqual(suggest(holder).folders, [inner[1], inner[0], other], "used now: they come first");
  saveConfig({ ...cfg, repos: [inner[1]] });
  assert.equal(suggest(holder).here, inner[0], "the only one left is the current one");
  rmSync(stateDir(), { recursive: true, force: true });
  for (const n of ["c", "d"]) mkdirSync(join(holder, n, ".git"), { recursive: true });
  assert.deepEqual(suggest(holder), { folders: [other], here: undefined, blind: false, crowded: 1 });
  assert.match(suggestText(suggest(home)), /1 folder that holds many projects, so the list may be incomplete/);
});

test("a possible key in a test never leads, and one reason is said once", () => {
  const maybe = finding("secret:/p/app:test/a.test.ts:Password", 50, { item: "Password in app/test/a.test.ts", confidence: "low", matches: [{ repo: "/p/app", file: "test/a.test.ts", line: 1, kind: "test" }] });
  const gap = (n: string) => finding(`unknown:mcp:${n}`, 0, { rating: undefined, outcome: "unknown", item: n, change: "Not checked: it has no address" });
  const text = firstResult(scan(maybe, pack("lodash", 60), ...["a", "b", "c", "d"].map(gap)), 1).join("\n");
  assert.match(text, /1\. Finding 2, /); assert.doesNotMatch(text, /a\.test\.ts/); assert.match(text, /Other findings: 1\./);
  assert.match(text, /Could not be checked: 4\. a, b and 2 more: Not checked: it has no address$/m);
});

test("no fix is offered where the project's folder isn't in git, because it would stop there", async () => {
  const git = (d: string) => { mkdirSync(d, { recursive: true }); assert.equal(spawnSync("git", ["-C", d, "init", "-q"]).status, 0); return d; };
  const plain = join(home, "code", "plain"), whole = git(join(home, "code", "whole")), sub = join(git(join(home, "code", "mono")), "apps", "sub"), outer = join(home, "code", "outer"), inner = git(join(outer, "inner"));
  for (const d of [plain, sub]) mkdirSync(d, { recursive: true });
  // With an address on GitHub, so that a check reads them from there.
  for (const d of [whole, inner]) spawnSync("git", ["-C", d, "remote", "add", "origin", "https://github.com/acme/app.git"]);
  saveConfig({ ...cfg, repos: [plain, whole, sub, outer] });
  const at = (scope: string, score = 80) => pack("lodash", score, { scopes: [scope], advisory: { severity: "HIGH", listed: true } }), first = (...fs: Finding[]) => firstResult(scan(...fs), 1).join("\n"), html = (...fs: Finding[]) => page(scan(...fs));
  const go: Run = (cmd, args, cwd) => { const r = spawnSync(cmd, args, { cwd, encoding: "utf8" }); return { code: r.status, out: r.stdout, missing: false, timedOut: false }; };
  const get = (async (u: string) => new Response(JSON.stringify(String(u).includes("osv") ? { results: [{}] } : { "dist-tags": { latest: "1.0.1" }, versions: { "1.0.1": {} }, time: { "1.0.1": "2026-01-01T00:00:00Z" } }))) as unknown as typeof fetch;
  for (const p of [plain, outer]) {
    const name = p.split("/").pop()!, said: string[] = [], tools = { run: go, fetch: get, say: (s: string) => { said.push(s); } };
    saveScan(scan(at(name)));
    assert.equal(await fix(["start", "1"], tools), 1, "what the fix command itself does");
    assert.doesNotMatch(first(at(name)), /First fix to offer|maxwatch:fix/, name); assert.match(first(at(name)), /No fix to offer for finding 1: [^\n]*isn't in git/);
    assert.doesNotMatch(html(at(name)), /can prepare it|maxwatch:fix/, name); assert.match(html(at(name)), /Update to 1\.0\.1/); assert.match(html(at(name)), /You\. Watch can&#39;t prepare it: the project&#39;s folder isn&#39;t in git/);
    assert.doesNotMatch(html(finding(`route:${p}:open`, 70)), /maxwatch:fix/, "nor a draft");
    said.length = 0; assert.equal(await fix(["plan", "1"], tools), 0); assert.match(said.join("\n"), /isn't in git/); assert.doesNotMatch(said.join("\n"), /Go ahead/);
  }
  for (const p of ["whole", "sub"]) { assert.match(first(at(p)), /maxwatch:fix 1$/m, p); assert.match(html(at(p)), /Watch can prepare it: \/maxwatch:fix 1/, p); }
  assert.match(first(at("plain", 90), at("whole")), /maxwatch:fix 2$/m, "the next one that works");
  assert.match(html(pack("lodash", 80, { scopes: ["plain", "whole"] })), /maxwatch:fix 1/, "one of its projects is enough");
  saveConfig({ ...cfg, repos: [outer, inner] }); assert.match(first(at("inner")), /maxwatch:fix 1$/m, "the repository inside is watched itself");
});
