import "./home.js";
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import type { Ran, Run } from "../src/fix.js";
import { logInForm, stopInForm, type Choice } from "../src/forms.js";
import { add, loadHistory, notePull, problemsOf, record, saveHistory, settle, type History, type Seen } from "../src/history.js";
import { details, logPage, logWaits, partOf, putTotals, readPart, sendLog, totals, unsafe, when, type Part } from "../src/log.js";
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
  assert.match(logPage([partOf(h)]), /\| 0 \| 0 \| 0 \|\n\nCounted since 1 January 2027\.\n\nLeft out of all numbers: 1 that a person looked at and said is no problem\./); assert.match(details(h), /No problem, as a person said, so in none of these numbers\n[^\n]*next/);
  // It went away later. That is no fix, and it still isn't counted.
  const gone = add(h, seen(2, [])); assert.match(logPage([partOf(gone)]), /\| 0 \| 0 \| 0 \|/); assert.doesNotMatch(totals(gone), /\| 1 \|/);
  // It changed, so it is shown again and counts, from its first day.
  const back = add(h, seen(2, [f])); assert.equal(back.problems[KEY].hidden, undefined); assert.equal(back.problems[KEY].first, day(1)); assert.match(logPage([partOf(back)]), /\| 1 \| 0 \(0%\) \| 1 \|/); assert.doesNotMatch(logPage([partOf(back)]), /Left out/);
  // The project's own list does the same as you. One of two findings of a package left out leaves the package open.
  assert.equal(add(none(), seen(1, [{ ...f, left: "Our own example" }])).problems[KEY].hidden, true); assert.ok(!add(none(), seen(1, [{ ...f, left: "Our own example" }, pack("next", "15.1.0")])).problems[KEY].hidden);
});

test("the history starts from the last report, and knows Watch's pull requests", () => {
  saveScan({ at: day(1), findings: [pack("next", "15.0.0"), pack("left", "1.0.0")], notes: [], firstRun: false, ignored: 0 });
  notePull("https://github.com/acme/app/pull/7", "/w/app", [pack("next", "15.0.0")], true);
  record(seen(2, [], ["next@15.5.0", "left@1.0.1"]));
  let h = loadHistory()!; assert.equal(h.since, day(1)); assert.equal(how(h), "fixed");
  const asked: string[][] = [], gh = (state: string): Run => (_c, args) => { asked.push(args); return { code: 0, out: `a hint\n${state}\n`, missing: false, timedOut: false }; };
  h = settle(h, gh("OPEN")); assert.equal(partOf(h).pulls, 0, "an open pull request fixed nothing");
  h = settle(h, gh("MERGED")); settle(h, gh("OPEN")); assert.equal(asked.length, 2, "a settled one isn't asked about again");
  assert.match(logPage([partOf(h)]), /1 of 2 fixes came from pull requests/); assert.match(details(h), /2027-01-02 {2}Critical {2}app: next 15\.0\.0, by https:\/\/github\.com\/acme\/app\/pull\/7 \(automatic\)/);
  assert.match(totals(h), /\| Vulnerable package \| 2 \| 0 \| 0 \| 0 \| 2 \|[^]*1 of 2 came from pull requests/);
});

/** Findings of every kind, with a name of its own in every place that can hold one. */
const NAMES = ["zebra-shop", "yak-tools", "walrus.example", "Umbra", "tapir-pack", "sloth-team", "raccoon-setting", "quokka-file", "puffin-key", "osprey-model", "narwhal-org", "mac-of-moose"];
function named(): History {
  const cfg = { repos: ["/w/zebra-shop", "/w/yak-tools"], sites: ["https://walrus.example"], clouds: [{ kind: "supabase" as const, id: "Umbra", name: "sloth-team" }] }, repos = [{ name: "zebra-shop", path: "/w/zebra-shop", locked: [] }, { name: "yak-tools", path: "/w/yak-tools", locked: [] }];
  const stay = [pack("tapir-pack", "9.8.7", ["zebra-shop"]), find("secret:/w/yak-tools:src/quokka-file.ts:puffin-key"), find("site:walrus.example", { check: "site", item: "walrus.example", outcome: "notice" }), find("cloud:supabase:Umbra:raccoon-setting", { check: "cloud", item: "Supabase sloth-team", change: "raccoon-setting is off", outcome: "notice" }), find("model:osprey-model", { check: "api", item: "model osprey-model", outcome: "deadline", matches: [{ repo: "zebra-shop", file: "src/quokka-file.ts", line: 1, kind: "live" }] }), find("left:mac-of-moose", { check: "computer" })];
  let h = add(none(), seen(1, [...stay, pack("tapir-pack-two", "6.5.4", ["yak-tools"], 45)], [], { cfg, repos })); h = add(h, seen(2, stay, [], { cfg, repos }));
  return { ...h, sources: { "/w/zebra-shop": "github.com/narwhal-org/zebra-shop" }, pulls: [{ url: "https://github.com/narwhal-org/yak-tools/pull/77", project: "yak-tools", keys: ["security:npm:tapir-pack-two\0yak-tools"], state: "MERGED" }] };
}

test("only numbers reach the log: no name, version, address, file or words from a finding", () => {
  turnOn(named(), "mac-of-moose"); const h = named(), g = hub(); assert.equal(Object.values(h.problems).filter((p) => !p.gone).length, 6, "every kind of finding is in it");
  assert.match(sendLog(g.run)!, /^Updated/); const sent = [...g.files.entries()].flat().join("\n") + g.said.join("\n");
  for (const n of [...NAMES, "9.8.7", "6.5.4", "github.com", "pull/77", "/w/", "a key in code"]) assert.ok(!sent.toLowerCase().includes(n.toLowerCase()), n);
  // The same for everything that the history holds, whatever is added to it later.
  const words = Object.values(h.problems).flatMap((p) => [p.project, p.id, ...p.what.split(" "), ...(p.versions ?? [])]).filter((w) => w.length > 3 && !["This", "computer"].includes(w)); assert.ok(words.length > 10);
  // These two are also in the page's own fixed words.
  for (const w of words) if (w !== "code" && w !== "model") assert.ok(!sent.includes(w), w);
  assert.match(g.files.get("README.md")!, /\| 7 \| 1 \(14%\) \| 6 \|/); assert.match(sent, /1 of 1 fixes came from pull requests/);
  assert.ok([...g.files.keys()].every((x) => x === "README.md" || /^computers\/[0-9a-f]{8}\.json$/.test(x))); assert.deepEqual([...new Set(g.said)], ["Update the Watch log"]);
  for (const n of ["zebra-shop: tapir-pack 9.8.7", "yak-tools: tapir-pack-two 6.5.4", "pull/77"]) assert.ok(details(h).includes(n), `${n} can still be read here`);
  assert.doesNotMatch(totals(h), /zebra|yak|tapir|open/i); assert.match(totals(h), /Vulnerable package \| 0 \| 0 \| 1 \| 0 \| 1 \|/); assert.match(totals(none()), /Nothing that Watch found has been fixed yet/);
});

test("problems with the same words are counted one by one", () => {
  const cloud = (id: string, change: string) => find(`cloud:supabase:abc:${id}`, { check: "cloud", item: "Supabase shop", outcome: "notice", change, rating: { score: 30, why: ["a setting your cloud provider points out"] } }), cfg = { repos: ["/w/app"], sites: [], clouds: [{ kind: "supabase" as const, id: "abc", name: "shop" }] };
  const h = add(none(), seen(1, [cloud("a", "Same title (2). Supabase calls this a warning"), cloud("b", "Same title (2). Supabase calls this a note"), find("secret:/w/app:a.ts:npm token"), find("secret:/w/app:a.ts:other token")], [], { cfg }));
  assert.match(logPage([partOf(h)]), /\| 4 \| 0 \(0%\) \| 4 \|/); assert.equal(details(h).match(/Same title/g)!.length, 2);
});

/** Every row of both tables adds up, and so does every column. */
function adds(page: string, found: number, fixed: number) {
  for (const name of ["By category", "By level"]) {
    const rows = page.split(`## ${name}\n`)[1].split("\n## ")[0].split("\n").filter((x) => /^\| .*%/.test(x)).map((x) => x.split(" | ").slice(1, -1).map(Number));
    assert.ok(rows.length, name); for (const r of rows) assert.equal(r[0], r.slice(1).reduce((a, b) => a + b, 0), `${name}: ${r}`);
    const all = rows.at(-1)!, others = rows.slice(0, -1); assert.deepEqual(all.slice(0, 2), [found, fixed], name);
    if (others.length) assert.deepEqual(all, all.map((_, i) => others.reduce((n, r) => n + r[i], 0)), name);
  }
}

test("the share is only 100% when nothing is left, and only 0% when nothing is fixed", () => {
  const part = (fixed: number, open: number): Part => ({ format: 2, since: "2027-01-01", open: { key: { low: open } }, fixed: { key: { low: fixed } }, unclear: {}, pulls: 0, start: 0, months: {} });
  for (const [fixed, open, want] of [[999, 1, "`█████████░`&nbsp;99%"], [1, 999, "`█░░░░░░░░░`&nbsp;1%"], [3, 0, "`██████████`&nbsp;100%"], [0, 3, "`░░░░░░░░░░`&nbsp;0%"], [1, 1, "`█████░░░░░`&nbsp;50%"]] as const) assert.ok(logPage([part(fixed, open)]).includes(`| ${want} |`), want);
  assert.match(logPage([part(0, 0)]), /\| 0 \| 0 \| 0 \|\n[^]*Nothing was found yet\./);
});

test("found is always what is open, fixed or unclear, and never less than fixed", () => {
  const at = (n: number, month: number) => `2027-0${month}-0${n}T10:00:00.000Z`, a = pack("a", "1.0.0"), b = pack("b", "1.0.0"), c = pack("c", "1.0.0"), hide = { hidden: new Set([c.id]) };
  // Found and fixed, back again, fixed again, one hidden, one whose warning was taken back, and one that isn't watched any more.
  const steps: Seen[] = [seen(1, [a, b, c, pack("d", "1.0.0", ["gone"])], [], { ...hide, cfg: { repos: ["/w/app", "/w/gone"], sites: [], clouds: [] }, repos: [{ name: "app", path: "/w/app", locked: [] }, { name: "gone", path: "/w/gone", locked: [] }] }), seen(2, [b, c], [], hide), { ...seen(3, [a, c], ["b@1.0.0"], hide), at: at(1, 2) }, { ...seen(4, [c, pack("e", "1.0.0")], [], hide), at: at(1, 3) }, { ...seen(5, [c], [], hide), at: at(2, 4) }];
  let h = none();
  for (const x of steps) {
    h = add(h, x); const p = partOf(h), n = (y: Part["open"]) => Object.values(y).flatMap((k) => Object.values(k!)).reduce((q, r) => q + r, 0), found = n(p.open) + n(p.fixed) + n(p.unclear); assert.equal(p.out, 1);
    let f = 0, g = 0; for (const m of Object.keys(p.months).sort()) { f += p.months[m].found; g += p.months[m].fixed; assert.ok(g <= f, `${m}: ${g} fixed of ${f} found`); }
    assert.equal(f, found, "the months add up to what was found"); assert.equal(g, n(p.fixed)); assert.match(logPage([p]), new RegExp(`\\| Found \\| Fixed \\| Open \\|\\n.*\\n\\| ${found} \\| ${g} \\(\\d+%\\) \\| ${n(p.open)} \\|`)); adds(logPage([p]), found, g);
  }
  const page = logPage([partOf(h)]); assert.match(page, /\| 3 \| 2 \(67%\) \| 0 \|\n\n1 of them went away without a clear fix and isn't counted as fixed\. Counted since[^\n]*\n\nLeft out of all numbers: 1 that/); assert.match(page, /\| 2027-04 \| 0 \| 1 \|\n\| 2027-03 \| 1 \| 1 \|\n\| 2027-01 \| 2 \| 0 \|\n\nThe first check found 2 of them\. A month can have more fixed/);
  assert.doesNotMatch(page + totals(h), /\| {2}\|/, "no empty cells");
});

test("two computers are added up, and only numbers are taken from the other's file", () => {
  const a = partOf(add(none(), seen(1, [pack("next", "15.0.0")]))), b = partOf(add(add(none(), seen(1, [pack("next", "15.0.0")])), seen(2, [pack("left", "1.0.0", ["app"], 10)])));
  const page = logPage([a, b]); assert.match(page, /\| 3 \| 1 \(33%\) \| 2 \|\n[^]*2 computers together/); assert.match(page, /\| \*\*Vulnerable package\*\*<br>[^|]+ \| 3 \| 1 \| 2 \| `███░░░░░░░`&nbsp;33% \|/); adds(page, 3, 1); assert.match(page, /\| 2027-01 \| 3 \| 1 \|\n\nThe first check found 2 of them\./);
  assert.deepEqual(readPart(JSON.stringify(a))!.open.package, { now: 1, week: 0, later: 0, low: 0 }); assert.equal(logPage([readPart(JSON.stringify(a))!]), logPage([a]));
  const evil = readPart(JSON.stringify({ ...a, name: "zebra", hidden: { package: { now: "zebra" } }, unclear: { key: { week: -1 }, code: -1 }, open: { package: { now: 1.5, zebra: 3 }, zebra: { now: 1 } }, fixed: { package: { low: 1 } }, months: { "<img>": { found: 1 }, "2027-02": { found: "zebra", fixed: 2 } } }))!;
  assert.doesNotMatch(JSON.stringify(evil) + logPage([evil]), /zebra|<img|-1|1\.5/); assert.match(logPage([evil]), /\| 1 \| 1 \(100%\) \| 0 \|\n[^]*\| 2027-02 \| 0 \| 2 \|/);
  // A file from before 0.22.0 had a table for what was hidden.
  const old = readPart(JSON.stringify({ ...a, hidden: { key: { low: 2 }, code: { now: 1 } } }))!; assert.equal(old.out, 3); assert.match(logPage([old, b]), /\| 3 \| 1 \(33%\) \| 2 \|\n[^]*Left out of all numbers: 3 that a person looked at and said are no problem/);
  for (const x of ["{}", "no", JSON.stringify({ ...a, since: "zebra" }), JSON.stringify({ computer: "mac", since: day(1), problems: [] })]) assert.equal(readPart(x), undefined);
});

/** A pretend GitHub that keeps files. */
function hub(o: { open?: boolean; files?: Record<string, string>; fail?: string } = {}) {
  const files = new Map(Object.entries(o.files ?? {})), puts: string[] = [], said: string[] = [], ok = (out = ""): Ran => ({ code: 0, out, missing: false, timedOut: false }), gone: Ran = { code: 1, out: "", err: "gh: Not Found (HTTP 404)", missing: false, timedOut: false };
  const run: Run = (_c, args, _d, input) => {
    if (o.fail) return { ...gone, err: o.fail };
    const at = args.find((x) => x.startsWith("repos/"))!.replace("repos/me/log", "");
    if (at === "") return ok(`${!o.open}\n`);
    const path = at.replace("/contents/", "");
    if (input) said.push(JSON.parse(input).message);
    if (args.includes("DELETE")) { assert.equal(JSON.parse(input!).sha, `sha-${path}`); assert.ok(files.delete(path)); puts.push(`-${path}`); return ok(); }
    if (args.includes("PUT")) { const j = JSON.parse(input!); assert.equal(j.sha, files.has(path) ? `sha-${path}` : undefined); files.set(path, Buffer.from(j.content, "base64").toString()); puts.push(path); return ok(); }
    if (path === "computers") { const l = [...files.keys()].filter((f) => f.startsWith("computers/")); return l.length ? ok(l.map((f) => f.slice(10)).join("\n") + "\n") : gone; }
    return files.has(path) ? ok(JSON.stringify({ encoding: "base64", sha: `sha-${path}`, content: Buffer.from(files.get(path)!).toString("base64").replace(/(.{60})/g, "$1\n") })) : gone;
  };
  return { run, files, puts, said };
}
function turnOn(h = add(none(), seen(1, [pack("next", "15.0.0")])), name = "mac") { saveConfig({ ...loadConfig(), log: { repo: "me/log", name } }); saveHistory(h); }

test("the log is written once, and again only when something changed", () => {
  assert.equal(sendLog(hub().run), undefined, "off to begin with"); turnOn();
  const g = hub();
  assert.match(sendLog(g.run)!, /Updated the private log/); const own = `computers/${loadHistory()!.code}.json`; assert.deepEqual(g.puts, [own, "README.md"]);
  assert.match(g.files.get("README.md")!, /\| 1 \| 0 \(0%\) \| 1 \|/);
  assert.match(sendLog(g.run)!, /is up to date/); assert.equal(g.puts.length, 2);
  record(seen(2, [])); sendLog(g.run); assert.match(g.files.get("README.md")!, /\| 1 \| 1 \(100%\) \| 0 \|/);
  assert.deepEqual([...g.files.keys()], [own, "README.md"], "it keeps its name");
});

test("the file with names from an older Watch goes, but no file of another computer or of yours", () => {
  const old = (computer: string) => JSON.stringify({ computer, since: day(1), problems: [{ project: "zebra", what: "next" }] }), files = { "README.md": "<!-- Written by MAXME Watch. Changes made by hand are lost. -->\nzebra", "computers/mac.json": old("mac"), "computers/mini.json": old("mini") };
  turnOn(); const g = hub({ files }), say = sendLog(g.run)!;
  assert.deepEqual(g.puts.slice(1), ["README.md", "-computers/mac.json"], "only after the new page is there"); assert.match(say, /still in the repository's git history/); assert.match(say, /Not counted[^]*computers\/mini\.json/); assert.doesNotMatch(say, /mac\.json/);
  assert.match(g.files.get("README.md")!, /\| 1 \| 0 \(0%\) \| 1 \|/); assert.doesNotMatch(g.files.get("README.md")!, /zebra|mini/); assert.ok(g.files.has("computers/mini.json"));
  assert.doesNotMatch(sendLog(g.run)!, /git history/, "said once");
  turnOn(); const mine = hub({ files: { "computers/mac.json": "my own notes" } }); sendLog(mine.run); assert.equal(mine.files.get("computers/mac.json"), "my own notes");
});

test("it writes nothing to a public repository, or over a README of yours", () => {
  turnOn();
  for (const [g, why] of [[hub({ open: true }), /is not private/], [hub({ files: { "README.md": "# Mine" } }), /isn't Watch's/], [hub({ fail: "HTTP 500" }), /did not answer/]] as const) { assert.match(sendLog(g.run)!, why); assert.deepEqual(g.puts, []); }
  assert.match(unsafe(hub().run, "../x")!, /owner\/name/); assert.equal(unsafe(hub().run, "me/log"), null);
  assert.equal(unsafe(hub({ files: { "README.md": "<!-- Written by MAXME Watch. Changes made by hand are lost. -->\nold" } }).run, "me/log"), null, "a page from before the new name is its own");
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

// ---- Nothing gets lost on the way

test("two checks at once: neither overwrites the other, and the older one doesn't bring a fixed problem back", () => {
  record(seen(1, [pack("next", "15.0.0")], ["next@15.0.0"], { began: day(1) }));
  record(seen(3, [], ["next@15.5.0"], { began: "2027-01-03T09:59:00.000Z" }));
  record(seen(4, [pack("next", "15.0.0")], ["next@15.0.0"], { began: "2027-01-03T09:58:00.000Z" }));
  const h = loadHistory()!; assert.equal(how(h), "fixed"); assert.equal(h.problems[KEY].back, undefined); assert.equal(h.checked!.at, day(3));
  assert.ok(!existsSync(join(DIR, "history.json.lock")));
});

test("many processes writing at the same time keep every change", async () => {
  record(seen(1, []));
  const root = join(import.meta.dirname, ".."), code = `import { notePull } from ${JSON.stringify(join(root, "src/history.ts"))}; for (let i = 0; i < 5; i++) notePull(\`https://github.com/acme/app/pull/\${process.argv[1]}\${i}\`, "/w/app", []);`;
  await Promise.all([1, 2, 3, 4].map((n) => new Promise<void>((ok, no) => execFile(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code, String(n)], { cwd: root, env: { ...process.env, MAXME_WATCH_DIR: DIR } }, (e) => (e ? no(e) : ok())))));
  assert.equal(loadHistory()!.pulls.length, 20);
});

test("a check that ends while the log is being written stays", () => {
  saveConfig({ ...loadConfig(), log: { repo: "acme/log", name: "mac" } });
  record(seen(1, [pack("next", "15.0.0")], ["next@15.0.0"])); notePull("https://github.com/acme/app/pull/7", "/w/app", [pack("next", "15.0.0")]);
  let once = false;
  const go: Run = (_c, args) => { if (!once) { once = true; record(seen(2, [], ["next@15.5.0"])); } return { code: 1, out: "", err: "HTTP 500", missing: false, timedOut: false, ...(args[0] === "pr" ? { code: 0, out: "MERGED" } : {}) }; };
  assert.match(sendLog(go)!, /was not updated/);
  const h = loadHistory()!; assert.equal(how(h), "fixed"); assert.equal(h.pulls[0].state, "MERGED"); assert.equal(h.sent!.ok, false);
});

test("a log that wasn't written is tried again in a later session", () => {
  const min = (n: number) => Date.parse(day(2)) + n * 6e4, put = (more: Partial<History>) => saveHistory({ ...none(), checked: { began: day(2), at: day(2) }, ...more }), sent = (at: string, ok: boolean) => ({ sent: { at, ok, say: "" } });
  put({}); assert.equal(logWaits(min(60)), false, "it is off");
  saveConfig({ ...loadConfig(), log: { repo: "acme/log", name: "mac" } });
  assert.equal(logWaits(min(5)), false, "the check may still be at it"); assert.equal(logWaits(min(11)), true, "cut off before writing");
  put(sent(day(1), true)); assert.equal(logWaits(min(11)), true, "the last check isn't in it"); put(sent(day(3), true)); assert.equal(logWaits(min(9999)), false);
  put(sent(day(2), false)); assert.equal(logWaits(min(5)), false); assert.equal(logWaits(min(11)), true);
});

test("the page starts with the totals, then says when the check was, in the computer's time zone", () => {
  const h = { ...add(none(), seen(1, [pack("next", "15.0.0")])), code: "abc" }, p = partOf(h), la = "America/Los_Angeles", page = logPage([p], la);
  assert.match(page, /^<!-- Written[^\n]+\n<!-- Checked: 2027-01-01T10:00Z -->\n# MaxWatch log\n\n## Total numbers\n\n\| Found \| Fixed \| Open \|\n\| ---: \| ---: \| ---: \|\n\| 1 \| 0 \(0%\) \| 1 \|\n\nCounted since 1 January 2027\.\n\nLast updated: 1 January 2027, 2:00 AM PST\n\n## By category\n[^]*\n## By level\n[^]*\n## By month\n/);
  assert.doesNotMatch(page, /more (?:is|went)|Other/);
  assert.equal(when("2026-12-30T22:24Z", la), "30 December 2026, 2:24 PM PST"); assert.equal(when("2026-07-01T06:05Z", la), "30 June 2026, 11:05 PM PDT", "summer time, and the day before");
  assert.equal(when("2026-12-31T23:30Z", "Europe/Berlin"), "1 January 2027, 12:30 AM GMT+1"); assert.equal(when("2026-07-01T12:00Z", "UTC"), "1 July 2026, 12:00 PM UTC");
  const two = logPage([p, { ...p, checked: "2027-01-03T10:00" }], la); assert.match(two, /\nLast updated: 3 January 2027, 2:00 AM PST\. Last checks of the other computers: 1 January 2027, 2:00 AM PST\n/);
  assert.deepEqual(readPart(JSON.stringify(p))!.checked, "2027-01-01T10:00"); for (const checked of ["zebra-shop", "2027-13-99T99:99"]) assert.equal(readPart(JSON.stringify({ ...p, checked }))!.checked, undefined, "no other words get through, and no impossible time");
  const { checked: _c, ...old } = p; assert.doesNotMatch(logPage([old]), /Last updated|Checked:/);
});

test("the time alone doesn't write the page again, but a new check does", () => {
  turnOn(); const g = hub(), had = process.env.TZ;
  try {
    process.env.TZ = "America/Los_Angeles"; sendLog(g.run); assert.match(g.files.get("README.md")!, /2:00 AM PST/); const n = g.puts.length;
    process.env.TZ = "Asia/Tokyo"; assert.match(logPage([partOf(loadHistory()!)]), /7:00 PM GMT\+9/); assert.match(sendLog(g.run)!, /is up to date/); assert.equal(g.puts.length, n, "another time zone, the same check");
    record(seen(2, [pack("next", "15.0.0")])); sendLog(g.run); assert.deepEqual(g.puts.slice(n), [`computers/${loadHistory()!.code}.json`, "README.md"], "a check that found the same"); assert.match(g.files.get("README.md")!, /Last updated: 2 January 2027, 7:00 PM GMT\+9/);
    // The file was written, but the page wasn't: the next try still brings the new time.
    record(seen(3, [pack("next", "15.0.0")])); const page = g.files.get("README.md")!; sendLog(g.run); g.files.set("README.md", page); sendLog(g.run); assert.match(g.files.get("README.md")!, /Last updated: 3 January/);
  } finally { if (had === undefined) delete process.env.TZ; else process.env.TZ = had; }
});

test("after the move from the old plugin name, the same history and log go on", () => {
  const { MAXME_WATCH_DIR: _d, ...env } = process.env, where = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", 'import { stateDir } from "./src/state.ts"; console.log(stateDir())'], { cwd: join(import.meta.dirname, ".."), env, encoding: "utf8" }).stdout.trim();
  assert.match(where, /[\\/]\.maxme-watch$/, "the folder keeps its name");
  // As 0.18.0 wrote them, as the plugin maxme-watch.
  const log = { repo: "acme/log", name: "mac" }, problem = { ...add(none(), seen(1, [pack("next", "15.0.0")])).problems[KEY] };
  writeFileSync(join(DIR, "config.json"), JSON.stringify({ repos: ["/w/app"], daily: true, log }));
  writeFileSync(join(DIR, "history.json"), JSON.stringify({ since: day(1), watch: "0.18.0", problems: { [KEY]: problem }, pulls: [], code: "a1b2c3d4", sent: { at: day(1), ok: true, say: "" } }));
  record(seen(2, [], ["next@15.5.0"]));
  const h = loadHistory()!; assert.equal(how(h), "fixed"); assert.equal(h.since, day(1)); assert.equal(h.code, "a1b2c3d4"); assert.deepEqual(loadConfig().log, log); assert.equal(logWaits(Date.parse(day(3))), true);
});
