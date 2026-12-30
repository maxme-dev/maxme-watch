import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import type { Ran, Run } from "../src/fix.js";
import { logInForm, stopInForm, type Choice } from "../src/forms.js";
import { add, loadHistory, notePull, problemsOf, record, saveHistory, settle, type History, type Seen } from "../src/history.js";
import { logPage, partOf, putTotals, readPart, sendLog, totals, unsafe } from "../src/log.js";
import { VERSION } from "../src/mcp.js";
import { loadConfig, saveConfig, saveScan } from "../src/state.js";
import type { Finding } from "../src/types.js";

const DIR = process.env.MAXME_WATCH_DIR = mkdtempSync(join(tmpdir(), "watch-history-"));
after(() => rmSync(DIR, { recursive: true, force: true }));
beforeEach(() => { for (const f of ["history.json", "latest.json", "daily.json", "config.json", "fixes.json"]) rmSync(join(DIR, f), { force: true }); });

const find = (id: string, more: Partial<Finding> = {}): Finding => ({ id, check: "code", item: "x", change: "y", outcome: "security", action: "review", checked_at: "2026-12-29", rating: { score: 60, why: ["a key in code"] }, ...more });
const pack = (name: string, version: string, scopes = ["app"], score = 80) => find(`security:npm:${name}@${version}`, { check: "package", item: `${name} ${version}`, scopes, advisory: { severity: "CRITICAL", listed: true }, rating: { score, why: ["published as critical"] } });
const gap = (id: string, check: Finding["check"] = "package"): Finding => find(id, { check, outcome: "unknown", rating: undefined });
const npm = (at: string) => { const i = at.lastIndexOf("@"); return { ecosystem: "npm" as const, name: at.slice(0, i), version: at.slice(i + 1) }; };
const day = (n: number) => `2027-01-0${n}T10:00:00.000Z`;
const seen = (n: number, findings: Finding[], locked: string[] = [], more: Partial<Seen> = {}): Seen => ({ at: day(n), findings, hidden: new Set(), cfg: { repos: ["/w/app"], sites: ["https://acme.com"], clouds: [] }, repos: [{ name: "app", path: "/w/app", locked: locked.map(npm) }], ...more });
const none = (): History => ({ since: day(1), watch: VERSION, problems: {}, pulls: [] });
const KEY = "security:npm:next\0app", how = (h: History, k = KEY) => h.problems[k]?.gone ? h.problems[k].how : "open";

test("a package counts as fixed only when the vulnerable version is really gone", () => {
  const h = add(none(), seen(1, [pack("next", "15.0.0")], ["next@15.0.0"]));
  assert.equal(how(add(h, seen(2, [], ["next@15.5.0"]))), "fixed");
  assert.equal(how(add(h, seen(2, [], ["next@15.0.0"]))), "unclear", "the warning was taken back");
  const moved = add(h, seen(2, [pack("next", "15.1.0")], ["next@15.1.0"]));
  assert.equal(how(moved), "open", "another vulnerable version is no fix"); assert.equal(moved.problems[KEY].first, day(1)); assert.deepEqual(moved.problems[KEY].versions, ["15.1.0"]);
  for (const id of ["unknown:osv", "unknown:osv-part", "unknown:check:packages", "unknown:/w/app:package-lock.json", "unknown:repo:/w/app"]) assert.equal(how(add(h, seen(2, [gap(id)], []))), "open", id);
  assert.equal(how(add(h, seen(2, [gap("unknown:osv-other")], []))), "fixed");
  assert.equal(how(add(h, seen(2, [], [], { repos: [] }))), "open", "a missing folder says nothing");
  assert.equal(how(add(h, seen(2, [], [], { cfg: { repos: [], sites: [], clouds: [] }, repos: [] }))), "unwatched");
});

test("one that comes back is open again, from its first day", () => {
  let h = add(none(), seen(1, [pack("next", "15.0.0")])); h = add(h, seen(2, [])); assert.equal(how(h), "fixed");
  h = add(h, seen(3, [pack("next", "15.0.0")])); assert.equal(how(h), "open"); assert.equal(h.problems[KEY].first, day(1));
});

test("other problems: the same check has to find nothing, with the same version of Watch", () => {
  const secret = "secret:npm token\0app", fs = [find("secret:/w/app:src/a.ts:npm token"), find("site:acme.com", { check: "site", outcome: "notice" }), find("left:history", { check: "computer" })], h = add(none(), seen(1, fs));
  assert.deepEqual(Object.keys(h.problems).sort(), ["left:history\0This computer", secret, "site\0acme.com"].sort());
  assert.equal(how(add(h, seen(2, [find("secret:/w/app:src/b.ts:npm token")])), secret), "open", "it only moved to another file");
  const done = add(h, seen(2, [])); assert.equal(how(done, secret), "fixed"); assert.equal(how(done, "site\0acme.com"), "fixed"); assert.equal(how(done, "left:history\0This computer"), "unclear", "old chats go away by themselves");
  assert.equal(how(add({ ...h, watch: "0.1.0" }, seen(2, [])), secret), "unclear");
  assert.equal(how(add(h, seen(2, [gap("unknown:site:acme.com", "site")])), "site\0acme.com"), "open");
  assert.equal(how(add(h, seen(2, [gap("unknown:check:keys", "code")])), secret), "open");
});

test("what is no problem is left out, and hiding is not fixing", () => {
  for (const f of [find("major:app", { check: "package", outcome: "update" }), find("changed:x", { check: "tooling", outcome: "changed" }), find("vendor:X:1", { check: "api", outcome: "affects" }), find("samples:app", { check: "package", outcome: "notice" }), gap("unknown:osv")]) assert.deepEqual(problemsOf(f), [], f.id);
  const f = pack("next", "15.0.0"), h = add(none(), seen(1, [f], [], { hidden: new Set([f.id]) }));
  assert.equal(how(h), "open"); assert.equal(h.problems[KEY].hidden, true);
  assert.match(logPage([partOf(h, "mac")]), /0 open, 0 fixed[^]*1 more problem you hid/);
});

test("the history starts from the last report, and knows Watch's pull requests", () => {
  saveScan({ at: day(1), findings: [pack("next", "15.0.0"), pack("left", "1.0.0")], notes: [], firstRun: false, ignored: 0 });
  notePull("https://github.com/acme/app/pull/7", "/w/app", [pack("next", "15.0.0")], true);
  record(seen(2, [], ["next@15.5.0", "left@1.0.1"]));
  let h = loadHistory()!; assert.equal(h.since, day(1)); assert.equal(how(h), "fixed");
  const asked: string[][] = [], gh = (state: string): Run => (_c, args) => { asked.push(args); return { code: 0, out: `a hint\n${state}\n`, missing: false, timedOut: false }; };
  h = settle(h, gh("OPEN")); assert.equal(partOf(h, "mac").problems.some((r) => r.pr), false, "an open pull request fixed nothing");
  h = settle(h, gh("MERGED")); settle(h, gh("OPEN")); assert.equal(asked.length, 2, "a settled one isn't asked about again");
  assert.match(logPage([partOf(h, "mac")]), /\| 2027-01-02 \| Critical \| app \| next 15\.0\.0 \| \[pull request 7\]\(https:\/\/github\.com\/acme\/app\/pull\/7\), automatic \|/);
  assert.match(totals(h), /\| Vulnerable package \| 2 \|  \|  \|  \| 2 \|[^]*1 of 2 came from pull requests/);
});

test("nothing private leaves: no path or file in the log, no name or open problem in the totals", () => {
  const h = add(add(none(), seen(1, [pack("next", "15.0.0"), pack("open-one", "1.0.0", ["app"], 90), find("secret:/w/app:src/hidden-place.ts:npm token")])), seen(2, [pack("open-one", "1.0.0", ["app"], 90), find("secret:/w/app:src/hidden-place.ts:npm token")]));
  const text = JSON.stringify(partOf(h, "mac")) + logPage([partOf(h, "mac")]);
  assert.doesNotMatch(text, /hidden-place|\/w\/app|secret:/); assert.match(text, /A key in code/);
  assert.doesNotMatch(totals(h), /app|next|open|mac/i); assert.match(totals(h), /Vulnerable package \| 1 \|/);
  assert.match(totals(none()), /Nothing that Watch found has been fixed yet/);
});

test("problems with the same words are counted one by one", () => {
  const cloud = (id: string, change: string) => find(`cloud:supabase:abc:${id}`, { check: "cloud", item: "Supabase shop", outcome: "notice", change, rating: { score: 30, why: ["a setting your cloud provider points out"] } }), cfg = { repos: ["/w/app"], sites: [], clouds: [{ kind: "supabase" as const, id: "abc", name: "shop" }] };
  const h = add(none(), seen(1, [cloud("a", "Same title (2). Supabase calls this a warning"), cloud("b", "Same title (2). Supabase calls this a note"), find("secret:/w/app:a.ts:npm token"), find("secret:/w/app:a.ts:other token")], [], { cfg })), a = partOf(h, "a");
  assert.match(logPage([a]), /4 open/); assert.match(logPage([a, partOf(h, "b")]), /4 open/, "and once for two computers"); assert.equal(a.problems.filter((r) => r.what === "Same title (2)").length, 2);
  const old = { ...a, problems: a.problems.map(({ key: _, ...r }) => r) }; assert.match(logPage([old]), /4 open/);
});

test("two computers share one page, and names can't break it", () => {
  const a = partOf(add(none(), seen(1, [pack("next", "15.0.0")])), "a"), b = partOf(add(add(none(), seen(1, [pack("next", "15.0.0")])), seen(2, [])), "b");
  assert.match(logPage([a, b]), /1 open, 0 fixed/); assert.match(logPage([b, b]), /0 open, 1 fixed/);
  const evil = partOf(add(none(), seen(1, [pack("x|<img src=x>[a](http://b)`", "1.0.0")])), "a");
  assert.doesNotMatch(logPage([evil]), /<img|\]\(http:\/\/b/);
  assert.equal(readPart("{}"), undefined); assert.equal(readPart("no"), undefined);
  assert.equal(readPart(JSON.stringify({ ...a, problems: [...a.problems, { project: "x" }, { ...a.problems[0], kind: "nope" }] }))!.problems.length, 1);
});

/** A pretend GitHub that keeps files. */
function hub(o: { open?: boolean; files?: Record<string, string>; fail?: string } = {}) {
  const files = new Map(Object.entries(o.files ?? {})), puts: string[] = [], ok = (out = ""): Ran => ({ code: 0, out, missing: false, timedOut: false }), gone: Ran = { code: 1, out: "", err: "gh: Not Found (HTTP 404)", missing: false, timedOut: false };
  const run: Run = (_c, args, _d, input) => {
    if (o.fail) return { ...gone, err: o.fail };
    const at = args.find((x) => x.startsWith("repos/"))!.replace("repos/me/log", "");
    if (at === "") return ok(`${!o.open}\n`);
    const path = at.replace("/contents/", "");
    if (args.includes("PUT")) { const j = JSON.parse(input!); assert.equal(j.sha, files.has(path) ? `sha-${path}` : undefined); files.set(path, Buffer.from(j.content, "base64").toString()); puts.push(path); return ok(); }
    if (path === "computers") { const l = [...files.keys()].filter((f) => f.startsWith("computers/")); return l.length ? ok(l.map((f) => f.slice(10)).join("\n") + "\n") : gone; }
    return files.has(path) ? ok(JSON.stringify({ encoding: "base64", sha: `sha-${path}`, content: Buffer.from(files.get(path)!).toString("base64").replace(/(.{60})/g, "$1\n") })) : gone;
  };
  return { run, files, puts };
}
const turnOn = () => { saveConfig({ ...loadConfig(), log: { repo: "me/log", name: "mac" } }); saveHistory(add(none(), seen(1, [pack("next", "15.0.0")]))); };

test("the log is written once, and again only when something changed", () => {
  assert.equal(sendLog(hub().run), undefined, "off to begin with"); turnOn();
  const g = hub();
  assert.match(sendLog(g.run)!, /Updated the private log/); assert.deepEqual(g.puts, ["computers/mac.json", "README.md"]);
  assert.match(g.files.get("README.md")!, /\*\*1 open, 0 fixed\*\*/);
  assert.match(sendLog(g.run)!, /is up to date/); assert.equal(g.puts.length, 2);
  record(seen(2, [])); sendLog(g.run); assert.match(g.files.get("README.md")!, /0 open, 1 fixed/);
  g.files.set("computers/mini.json", "broken"); assert.match(sendLog(g.run)!, /was not updated.*mini\.json/); assert.equal(loadHistory()!.sent!.ok, false);
});

test("it writes nothing to a public repository, or over a README of yours", () => {
  turnOn();
  for (const [g, why] of [[hub({ open: true }), /is not private/], [hub({ files: { "README.md": "# Mine" } }), /isn't Watch's/], [hub({ fail: "HTTP 500" }), /did not answer/]] as const) { assert.match(sendLog(g.run)!, why); assert.deepEqual(g.puts, []); }
  assert.match(unsafe(hub().run, "../x")!, /owner\/name/); assert.equal(unsafe(hub().run, "me/log"), null);
});

test("only a person can turn the log on", async () => {
  const says = (what: string | null) => async (_m: string, _f: Record<string, Choice>) => (what === null ? null : { what }), tools = { check: () => null, send: () => "sent" };
  assert.match(await logInForm(undefined, says("x")), /Which repository/);
  for (const a of [null, "Nothing"]) { await logInForm("me/log", says(a), tools); assert.equal(loadConfig().log, undefined); }
  assert.match(await logInForm("me/log", says("Yes, to me/log"), { check: () => "It is not private." }), /not private/); assert.equal(loadConfig().log, undefined);
  assert.match(await logInForm("me/log", says("Yes, to me/log"), tools), /is on/); assert.equal(loadConfig().log!.repo, "me/log");
  await stopInForm(says("The private log: me/log")); assert.equal(loadConfig().log, undefined);
  const cli = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "log", "on", "me/log"], { encoding: "utf8", env: { ...process.env, CLAUDECODE: "1" } });
  assert.equal(cli.status, 2); assert.match(cli.stderr, /approve log me\/log/);
});

test("the totals go between their two marks only", () => {
  const f = join(DIR, "R.md"); writeFileSync(f, "a\n<!-- watch totals start -->\nold\n<!-- watch totals end -->\nz\n");
  putTotals(f, "new\n"); assert.equal(readFileSync(f, "utf8"), "a\n<!-- watch totals start -->\n\nnew\n\n<!-- watch totals end -->\nz\n"); assert.equal(putTotals(f, "new\n"), "Nothing changed.");
  writeFileSync(f, "a"); assert.throws(() => putTotals(f, "new"), /Put these two lines/);
});
