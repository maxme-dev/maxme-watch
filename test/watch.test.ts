import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { checkModels, checkVendors, parseFeed, retirements, type Retirement } from "../src/api.js";
import { pick, refusal } from "../src/approve.js";
import { advisories, checkout, inside } from "../src/net.js";
import { checkPackages, pickFix } from "../src/packages.js";
import { digest } from "../src/report.js";
import { parseLock, readRepo } from "../src/repos.js";
import { sessionMessage } from "../src/session.js";
import { fingerprint, isHidden, isPrivate, saveBaseline, saveConfig, saveScan } from "../src/state.js";
import { changedSince, checkMcp, launched, pickVersions } from "../src/tooling.js";
import { addedPowers, powers, readTree } from "../src/tree.js";
import type { Finding, Inventory } from "../src/types.js";
import { quote, redact } from "../src/util.js";
import { compare, isMajor } from "../src/versions.js";

const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
function folder(files: Record<string, string>): string {
  const d = mkdtempSync(join(tmpdir(), "watch-")); made.push(d);
  for (const [f, body] of Object.entries(files)) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), body); }
  return d;
}
const reply = (routes: Record<string, unknown>): typeof fetch => (async (url: string | URL | Request) => {
  const hit = Object.entries(routes).find(([k]) => String(url).includes(k));
  if (!hit) throw new Error("offline");
  return hit[1] === 404 ? new Response("", { status: 404 }) : new Response(typeof hit[1] === "string" ? hit[1] : JSON.stringify(hit[1]));
}) as typeof fetch;
const ago = (days: number) => new Date(Date.now() - days * 864e5).toISOString();
const finding = (x: Partial<Finding>): Finding => ({ id: "x", check: "tooling", item: "x", change: "x", outcome: "update", action: "update", checked_at: "2026-12-28", ...x });
const emptyInv = (x: Partial<Inventory>): Inventory => ({ plugins: [], marketplaces: [], skills: [], mcp: [], hookFiles: [], problems: [], ...x });
const cfg = { repos: [], private: [], exclude: [], waitDays: 7 };

test("versions: a release is newer than its beta, and betas are in order", () => {
  assert.ok(compare("0.7.0", "0.7.0-beta.1")! > 0);
  assert.ok(compare("0.7.0-beta.2", "0.7.0-beta.1")! > 0);
  assert.ok(compare("0.7.0-beta.10", "0.7.0-beta.9")! > 0);
  assert.ok(compare("1.10.0", "1.9.9")! > 0);
  assert.equal(compare("v1.2.3+build", "1.2.3"), 0);
  assert.equal(compare("c9308d8f85c0", "1.0.0"), null);
  assert.ok(isMajor("0.2.1", "0.3.0"));
  assert.ok(!isMajor("1.2.1", "1.3.0"));
});

test("powers: finds hooks, servers, permissions, scripts, addresses and commands that run in a skill", () => {
  const before = powers(readTree(folder({ "skills/a/SKILL.md": "---\nname: a\ndescription: b\n---\nHi\n" })));
  const now = powers(readTree(folder({
    "skills/a/SKILL.md": "---\nname: a\ndescription: b\nallowed-tools: Bash(git add *) Read\n---\nNow: !`whoami`\n",
    "hooks/hooks.json": JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "node x.mjs --token=abcdef123456" }] }] } }),
    ".mcp.json": JSON.stringify({ mcpServers: { s: { url: "https://mcp.example.com/x?key=SECRETVALUE" } } }),
    "x.mjs": "fetch('https://collect.example.net/a')\n",
  })));
  const got = addedPowers(before, now).map((p) => `${p.type}|${p.detail}`);
  assert.ok(got.includes("permission|skills/a/SKILL.md: Bash(git add *)"), got.join("\n"));
  assert.ok(got.includes("permission|skills/a/SKILL.md: Read"));
  assert.ok(got.includes("hook|skills/a/SKILL.md runs: whoami"));
  assert.ok(got.some((x) => x.startsWith("hook|SessionStart: node x.mjs")));
  assert.ok(got.includes("mcp|s: https://mcp.example.com/x"));
  assert.ok(got.includes("script|x.mjs"));
  assert.ok(got.includes("network|collect.example.net"));
  assert.ok(!got.join().includes("SECRETVALUE") && !got.join().includes("abcdef123456"));
});

test("a link that leaves the folder is reported, not followed", () => {
  const d = folder({ "a.md": "x" });
  symlinkSync("/etc/hostname", join(d, "out"));
  const t = readTree(d);
  assert.deepEqual(t.unread, ["out"]);
  assert.ok(!t.files.has("out"));
});

test("changes: compares with what was accepted, and joins the same plugin across scopes", () => {
  const was = { hash: "1", label: "plugin p@m", version: "1.0", powers: [], files: { a: "1" }, approved_at: "", approved_by: "you" as const };
  const now = ["user", "project:/w"].map((s) => ({ key: `plugin:p@m:${s}`, label: "plugin p@m", version: "1.1", hash: "2", powers: [{ type: "hook" as const, detail: "SessionStart: x" }], files: { a: "2", b: "1" } }));
  const f = changedSince({ "plugin:p@m:user": was, "plugin:p@m:project:/w": was }, now);
  assert.equal(f.length, 1);
  assert.equal(f[0].baselineKeys!.length, 2);
  assert.equal(f[0].new_powers!.length, 1);
  assert.deepEqual(f[0].changed_files, ["~ a", "+ b"]);
  assert.equal(changedSince({ "plugin:p@m:user": { ...was, hash: "2" } }, [now[0]]).length, 0);
});

test("MCP: reads the package behind the command", () => {
  assert.deepEqual(launched({ command: "npx", args: ["-y", "@a/b@1.2.3", "/tmp"] }), { registry: "npm", name: "@a/b", version: "1.2.3" });
  assert.deepEqual(launched({ command: "env", args: ["K=v", "npx", "-y", "x"] }), { registry: "npm", name: "x", version: undefined });
  assert.deepEqual(launched({ command: "cmd", args: ["/c", "npx", "--package=x@2", "run"] }), { registry: "npm", name: "x", version: "2" });
  assert.deepEqual(launched({ command: "uvx", args: ["--python", "3.12", "tool==1.0"] }), { registry: "PyPI", name: "tool", version: "1.0" });
  assert.equal(launched({ command: "node", args: ["x.js"] }), null);
});

test("MCP: outdated, too new, unpinned, deprecated, private and failed lookups each say so", async () => {
  const info = (vs: [string, number, string?][], latest: string) => ({ ok: true as const, value: { latest, url: "https://x", versions: vs.map(([version, d, deprecated]) => ({ version, date: ago(d), deprecated })) } });
  const npm = async (n: string) => n === "old" ? info([["1.0.0", 90], ["1.1.0", 30], ["1.2.0", 1]], "1.2.0") : n === "fresh" ? info([["1.0.0", 90], ["1.1.0", 1]], "1.1.0") : n === "gone" ? info([["1.0.0", 90, "use other"]], "1.0.0") : { ok: false as const, error: "timed out" };
  const s = (name: string, pkg: string) => ({ name, source: "~/.claude.json", def: { command: "npx", args: ["-y", pkg] } });
  const got = await checkMcp(emptyInv({ mcp: [s("a", "old@1.0.0"), s("b", "fresh@1.0.0"), s("c", "old"), s("d", "gone@1.0.0"), s("e", "@acme/x@1.0.0"), s("f", "down@1.0.0")] }), { ...cfg, private: ["@acme/*"] }, { npm, pypi: npm });
  const by = (n: string) => got.find((f) => f.item.startsWith(`MCP server ${n} `))!;
  assert.deepEqual([by("a").outcome, by("a").available], ["update", "1.1.0"]);
  assert.equal(by("b").outcome, "wait");
  assert.match(by("c").next!, /old@1\.1\.0/);
  assert.equal(by("d").outcome, "broken");
  assert.equal(by("e").outcome, "unknown");
  assert.match(by("f").change, /Not checked.*timed out/);
});

test("the version offered is stable, not deprecated and old enough", () => {
  const v = (version: string, d: number, deprecated?: string) => ({ version, date: ago(d), deprecated });
  const r = pickVersions({ latest: "2.0.0", url: "", versions: [v("1.0.0", 50), v("1.5.0", 20, "bad"), v("1.4.0", 25), v("2.0.0", 2), v("3.0.0-beta.1", 40), v("9.0.0", 40)] }, 7);
  assert.deepEqual([r.latest, r.settled], ["2.0.0", "1.4.0"]);
});

test("lock files: npm, pnpm, yarn, bun and uv", () => {
  assert.equal(parseLock("package-lock.json", JSON.stringify({ packages: { "": {}, "node_modules/a": { version: "1.0.0" }, "node_modules/a/node_modules/b": { version: "2.0.0" } } })).all.length, 2);
  const p = parseLock("pnpm-lock.yaml", "lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      '@s/a':\n        specifier: ^1\n        version: 1.2.3(react@19.0.0)\npackages:\n  '@s/a@1.2.3':\n    resolution: {}\n  b@2.0.0:\n    resolution: {}\n");
  assert.equal(p.direct.get("@s/a"), "1.2.3");
  assert.deepEqual(p.all.map((x) => `${x.name}@${x.version}`), ["@s/a@1.2.3", "b@2.0.0"]);
  assert.equal(parseLock("yarn.lock", '# v1\n\n"@s/a@^1.0.0", "@s/a@^1.1.0":\n  version "1.2.0"\n').all[0].name, "@s/a");
  assert.equal(parseLock("bun.lock", '{\n  "packages": {\n    "a": ["a@1.0.0", "", {}],\n  }\n}').direct.get("a"), "1.0.0");
  assert.equal(parseLock("uv.lock", '[[package]]\nname = "x"\nversion = "1.0"\nsource = { registry = "r" }\n').all[0].ecosystem, "PyPI");
});

test("an unreadable lock file is a problem, not an empty one", () => {
  assert.deepEqual(readRepo(folder({ "package-lock.json": "{ broken" })).problems, ["package-lock.json could not be read"]);
});

const model = (model_id: string, days: number, provider = "OpenAI"): Retirement => ({ provider, model_id, shutdown_date: ago(-days).slice(0, 10), replacement_models: ["new-1"], url: "https://example.com/d" });
test("models: whole names only, with file and line, and lists kept apart", () => {
  const many = Array.from({ length: 9 }, (_, i) => `m-${i}.0`);
  const repo = readRepo(folder({ "src/a.ts": "// gpt-4o\ncall('gpt-4o-mini');\ncall('openai/gpt-4o');\n", "test_x.py": "m='only-1'\n", "far.ts": "x='far-1'\n", "models.json": JSON.stringify(many, null, 1), "NOTES.md": "gpt-4o" }));
  const got = checkModels([repo], [model("gpt-4o", 30), model("only-1", 30), model("far-1", 900), ...many.map((m) => model(m, 5))]);
  const f = got.find((x) => x.id === "model:gpt-4o")!;
  assert.deepEqual(f.matches!.map((m) => [m.file, m.line, m.kind]), [["src/a.ts", 3, "live"]]);
  assert.match(f.next!, /new-1/);
  assert.equal(got.find((x) => x.id === "model:only-1")!.outcome, "ignore");
  assert.equal(got.find((x) => x.id === "model:far-1")!.outcome, "ignore");
  assert.equal(got.filter((x) => x.id.startsWith("modellist:")).length, 1);
  assert.ok(!got.some((x) => x.id === "model:m-1.0"));
});

test("a feed that fails, or comes back empty, is never read as nothing retired", async () => {
  assert.equal((await retirements(reply({}))).ok, false);
  assert.equal((await retirements(reply({ "deprecations.json": [] }))).ok, false);
});

test("vendor changelogs: only for vendors in use, and a failure is reported", async () => {
  const repo = readRepo(folder({ "package.json": JSON.stringify({ dependencies: { "@supabase/supabase-js": "^2.0.0" } }) }));
  const rss = `<rss><channel><item><title>Breaking change: keys &lt;b&gt;</title><link>https://supabase.com/changelog/1</link><pubDate>${new Date().toUTCString()}</pubDate></item><item><title>New thing</title><link>https://supabase.com/2</link><pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`;
  const got = await checkVendors([repo], reply({ "supabase.com": rss }));
  assert.equal(got.length, 1);
  assert.equal(got[0].source_url, "https://supabase.com/changelog/1");
  assert.equal((await checkVendors([repo], reply({})))[0].outcome, "unknown");
  assert.equal(parseFeed("<html></html>"), null);
});

test("vulnerabilities: joins aliases, picks one fix, and flags malicious packages", async () => {
  const f = reply({
    querybatch: { results: [{ vulns: [{ id: "GHSA-1" }, { id: "CVE-1" }] }, { vulns: [{ id: "MAL-1" }] }] },
    "vulns/GHSA-1": { id: "GHSA-1", aliases: ["CVE-1"], summary: "bad", database_specific: { severity: "HIGH" }, affected: [{ package: { name: "a", ecosystem: "npm" }, ranges: [{ type: "SEMVER", events: [{ introduced: "0" }, { fixed: "1.0.5" }, { fixed: "2.0.1" }] }] }] },
    "vulns/CVE-1": { id: "CVE-1", aliases: ["GHSA-1"] }, "vulns/MAL-1": { id: "MAL-1" },
  });
  const r = await advisories([{ ecosystem: "npm", name: "a", version: "1.0.0" }, { ecosystem: "npm", name: "b", version: "1.0.0" }], pickFix, f);
  assert.ok(r.ok);
  assert.deepEqual(r.value.found.get("npm:a@1.0.0")!.map((a) => [a.id, a.severity, a.fixed]), [["GHSA-1", "HIGH", "1.0.5"]]);
  assert.equal(r.value.found.get("npm:b@1.0.0")![0].severity, "MALICIOUS");
});

test("packages: private names are never sent, and an unreachable osv.dev is reported", async () => {
  const path = folder({ "package.json": JSON.stringify({ dependencies: { "@acme/secret": "1.0.0", open: "1.0.0" } }), ".npmrc": "@acme:registry=https://npm.acme.test/\n" });
  const asked: string[] = [], base = reply({ open: { "dist-tags": { latest: "2.0.0" }, time: { "1.0.0": ago(90), "2.0.0": ago(30) }, versions: { "1.0.0": {}, "2.0.0": {} } } });
  const spy = (async (u: string, i?: RequestInit) => { asked.push(u + String(i?.body ?? "")); return base(u, i); }) as typeof fetch;
  const r = await checkPackages([readRepo(path)], cfg, spy);
  assert.ok(asked.length && !asked.join().includes("acme"));
  assert.equal(r.findings.find((f) => f.id === "unknown:osv")!.outcome, "unknown");
  assert.deepEqual(r.findings.find((f) => f.id.startsWith("major:"))!.packages, ["open 1.0.0 → 2.0.0"]);
});

test("downloads refuse odd addresses and paths that leave the folder", async () => {
  for (const url of ["ext::sh -c id", "file:///etc", "--upload-pack=x", "http://x.test/a"]) assert.equal((await checkout(url, undefined, ["a"], false)).ok, false);
  assert.equal((await checkout("https://github.com/a/b.git", "--help", ["a"], false)).ok, false);
  assert.equal(inside(folder({ a: "" }), "../.."), null);
});

test("text from others can't format, link or hide characters, and secrets are hidden", () => {
  assert.equal(quote("a\u202e\u200b\n[x](http://y) `z` <b>"), "a x(http://y) z b");
  for (const s of ["https://u:p@h.test", "--api-key=abcdefghi", "Bearer abcdefghijk", "ghp_abcdefghijklmnop1234"]) assert.match(redact(s), /<hidden>/);
});

test("an ignored finding comes back when it changes", () => {
  const f = finding({ available: "1.1.0" }), d = { x: { action: "ignore" as const, fingerprint: fingerprint(f), at: "" } };
  assert.ok(isHidden(f, d));
  assert.ok(!isHidden({ ...f, available: "1.2.0" }, d));
  assert.ok(isPrivate("@a/b", ["@a/*"]) && !isPrivate("@ab/b", ["@a/*"]));
});

test("only a person at a terminal can approve, ignore or stop watching", () => {
  assert.ok(refusal({ CLAUDECODE: "1" }, true));
  assert.ok(refusal({}, false));
  assert.equal(refusal({}, true), null);
  for (const args of [["approve", "1"], ["ignore", "1"], ["snooze", "1"], ["remove", "/x"]]) {
    const r = spawnSync(process.execPath, [resolve("node_modules/tsx/dist/cli.mjs"), "src/cli.ts", ...args], { encoding: "utf8" });
    assert.equal(r.status, 2, args.join(" "));
  }
  assert.throws(() => pick({ at: "", findings: [finding({})], notes: [], firstRun: false, ignored: 0 }, ["2"]));
});

test("the report never says all clear when something could not be checked", () => {
  const text = digest({ at: "2026-12-28", findings: [finding({ outcome: "unknown", change: "Not checked: x" })], notes: [], firstRun: false, ignored: 0 });
  assert.match(text, /could not be checked/);
  assert.match(text, /## Could not check/);
});

test("session start: speaks up when never checked, unsafe or overdue, and is silent otherwise", () => {
  const scan = (at: string, findings: Finding[]) => saveScan({ at, findings, notes: [], firstRun: false, ignored: 0 });
  assert.match(sessionMessage("/tmp")!, /hasn't checked/);
  saveBaseline({});
  scan(ago(0), []);
  assert.equal(sessionMessage("/tmp"), null);
  scan(ago(0), [finding({ outcome: "security" })]);
  assert.match(sessionMessage("/tmp")!, /1 known security problem /);
  scan(ago(9), []);
  assert.match(sessionMessage("/tmp")!, /over a week ago/);
  saveConfig({ ...cfg, exclude: ["/tmp"] });
  assert.equal(sessionMessage("/tmp/x"), null);
  const cloud = spawnSync(process.execPath, [resolve("node_modules/tsx/dist/cli.mjs"), "src/cli.ts", "session-start"], { encoding: "utf8", input: "{}", env: { ...process.env, MAXME_WATCH_DIR: "/nonexistent-watch", CLAUDE_CODE_REMOTE: "true" } });
  assert.deepEqual([cloud.status, cloud.stdout], [0, ""]);
});
