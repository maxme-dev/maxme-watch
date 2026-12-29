import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { checkPackages } from "../src/packages.js";
import { kindOf, page, savePage, summary, who } from "../src/page.js";
import { digest } from "../src/report.js";
import { parseLock, readRepo } from "../src/repos.js";
import { sortFindings } from "../src/scan.js";
import { exploited, isOpen, rate, runsSite } from "../src/score.js";
import type { AdvisoryFacts, Finding } from "../src/types.js";

process.env.MAXME_WATCH_DIR = mkdtempSync(join(tmpdir(), "watch-score-state-"));
const made: string[] = [process.env.MAXME_WATCH_DIR];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
function folder(files: Record<string, string>): string {
  const d = mkdtempSync(join(tmpdir(), "watch-score-")); made.push(d);
  for (const [f, body] of Object.entries(files)) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), body); }
  return d;
}
const cfg = { repos: [], private: [], exclude: [], daily: false, waitDays: 7, tools: {}, vendors: [], sites: [], clouds: [] };
const none = { sites: [], open: new Map<string, boolean>() };
const finding = (x: Partial<Finding>): Finding => ({ id: "x", check: "package", item: "x", change: "x", outcome: "security", action: "update", checked_at: "2026-12-29", ...x });
const bad = (a: AdvisoryFacts, x: Partial<Finding> = {}) => finding({ id: "security:npm:left@1.2.0", item: "left 1.2.0", installed: "1.2.0", available: "1.2.3", scopes: ["acme.com"], advisory: a, ...x });
const scan = (findings: Finding[]) => ({ at: "2026-12-29T10:00:00.000Z", findings, notes: ["a note"], firstRun: false, ignored: 0 });
const score = (f: Finding, ctx = none) => rate(f, ctx)?.score;

test("score: a vulnerable package starts from its severity, and every step has a reason", () => {
  assert.equal(score(bad({ severity: "CRITICAL", listed: true })), 80);
  assert.equal(score(bad({ severity: "HIGH", listed: false })), 40);
  assert.equal(score(bad({ severity: "LOW", listed: false, dev: true })), 0);
  assert.equal(score(bad({ severity: "MALICIOUS", listed: false, dev: true })), 100);
  assert.equal(score(bad({ severity: "MODERATE", listed: false, dev: true, exploited: true })), 90);
  const r = rate(bad({ severity: "CRITICAL", listed: true }), { ...none, sites: ["www.acme.com"] })!;
  assert.equal(r.score, 90);
  assert.deepEqual(r.why, ["critical severity", "your project lists it itself", "acme.com runs a website you watch"]);
  assert.match(rate(bad({ severity: "UNRATED", listed: true }), none)!.why[0], /no published severity/);
});

test("score: a project belongs to a website only when its folder has the same name", () => {
  assert.ok(runsSite("acme.com", ["acme.com"]));
  assert.ok(runsSite("Acme", ["www.acme.com"]));
  assert.ok(!runsSite("acme-tools", ["acme.com"]));
  assert.ok(!runsSite("app", ["app.acme.com"]));
});

test("score: a key counts more in a public project, and an unknown one is not called private", () => {
  const f = finding({ id: "secret:/x/a:src/b.ts:npm token", check: "code" });
  assert.equal(score(f, { ...none, open: new Map([["/x/a", true]]) }), 90);
  assert.equal(score(f, { ...none, open: new Map([["/x/a", false]]) }), 60);
  assert.equal(score(f, { ...none, open: new Map([["/x/ab", true]]) }), 75);
});

test("score: what couldn't be checked, and changes to your setup, get none", () => {
  for (const f of [finding({ id: "unknown:osv", outcome: "unknown" }), finding({ id: "changed:hook", outcome: "changed", check: "tooling" }), finding({ id: "update:plugin:a@b", outcome: "update", check: "tooling" }), finding({ outcome: "wait" })]) assert.equal(rate(f, none), undefined);
});

test("score: a passed deadline comes before a far one", () => {
  const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), at = (n: number) => score(finding({ id: "model:m", check: "api", outcome: "deadline", deadline: day(n) }))!;
  assert.deepEqual([at(-3), at(10), at(60), at(300)], [60, 50, 40, 20]);
});

test("score: findings of one kind are sorted by it", () => {
  const f = (id: string, n: number) => finding({ id, item: id, rating: { score: n, why: [] } });
  assert.deepEqual(sortFindings([f("a", 20), f("b", 90), finding({ id: "u", outcome: "unknown" }), f("c", 50)]).map((x) => x.id), ["b", "c", "a", "u"]);
});

test("lock file: only for development when every copy is", () => {
  const lock = (second: object) => JSON.stringify({ packages: { "node_modules/a": { version: "1.0.0", dev: true }, "node_modules/b/node_modules/a": { version: "1.0.0", ...second } } });
  assert.equal(parseLock("package-lock.json", lock({ dev: true })).all[0].devOnly, true);
  assert.equal(parseLock("package-lock.json", lock({})).all[0].devOnly, undefined);
});

const net = (kev: unknown) => (async (u: string, i?: { body: string }) => {
  u = String(u);
  if (u.includes("kev-data")) return kev === 404 ? new Response("", { status: 404 }) : new Response(JSON.stringify(kev));
  if (u.includes("querybatch")) return new Response(JSON.stringify({ results: (JSON.parse(i!.body) as { queries: { package: { name: string } }[] }).queries.map((q) => (q.package.name === "left" ? { vulns: [{ id: "GHSA-1" }] } : {})) }));
  if (u.includes("/vulns/")) return new Response(JSON.stringify({ id: "GHSA-1", aliases: ["CVE-2026-1"], summary: "bad", database_specific: { severity: "HIGH" }, affected: [{ package: { name: "left" }, ranges: [{ type: "SEMVER", events: [{ fixed: "1.2.3" }] }] }] }));
  return new Response(JSON.stringify({ "dist-tags": { latest: "1.2.3" }, versions: { "1.2.0": {} }, time: {} }));
}) as unknown as typeof fetch;
const project = () => readRepo(folder({ "package.json": '{"devDependencies":{"left":"^1.2.0"}}', "package-lock.json": JSON.stringify({ packages: { "node_modules/left": { version: "1.2.0", dev: true } } }) }));

test("packages: problems that attackers already use are marked, by CVE number", async () => {
  const r = await checkPackages([project()], cfg, net({ vulnerabilities: [{ cveID: "CVE-2026-1" }] }));
  assert.deepEqual(r.findings.find((f) => f.id.startsWith("security:"))!.advisory, { severity: "HIGH", listed: true, dev: true, exploited: true });
  assert.ok(!r.findings.some((f) => f.id === "unknown:kev"));
});

test("packages: when that list can't be read, the report says so and still has the finding", async () => {
  for (const answer of [404, {}, { vulnerabilities: [] }, { vulnerabilities: "x" }]) {
    const r = await checkPackages([project()], cfg, net(answer));
    assert.equal(r.findings.find((f) => f.id === "unknown:kev")!.outcome, "unknown");
    assert.equal(r.findings.find((f) => f.id.startsWith("security:"))!.advisory!.exploited, undefined);
  }
  assert.equal((await exploited(net(404))).ok, false);
});

test("public or not: asked only for GitHub, and a failure is not an answer", async () => {
  const say = (status: number, body: object = {}) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  assert.equal(await isOpen("git@github.com:a/b.git", say(200, { private: false })), true);
  assert.equal(await isOpen("https://github.com/a/b", say(404)), false);
  assert.equal(await isOpen("https://github.com/a/b", say(403)), undefined);
  assert.equal(await isOpen("https://gitlab.com/a/b", (async () => { throw new Error("asked"); }) as unknown as typeof fetch), undefined);
});

test("page: who does the fix", () => {
  assert.equal(who(bad({ severity: "HIGH", listed: true })), "watch");
  assert.equal(who(bad({ severity: "HIGH", listed: true }, { available: "2.0.0" })), "agree");
  assert.equal(who(finding({ id: "secret:/x/a:f.ts:npm token", check: "code" })), "you");
  assert.equal(who(finding({ id: "changed:hook", outcome: "changed", check: "tooling" })), "approve");
  assert.equal(who(finding({ id: "unknown:osv", outcome: "unknown" })), "none");
});

test("page: names from outside can't add anything to it, and it loads nothing", () => {
  const evil = `<img src=x onerror=alert(1)>"'&`, f = bad({ severity: "HIGH", listed: true }, { item: evil, change: evil, scopes: [evil], next: evil, entries: [evil], source_url: `https://a.test/"onclick="x`, rating: { score: 60, why: [evil] } });
  const html = page(scan([f, finding({ id: `secret:/x/${evil}:f:k`, check: "code", item: evil, matches: [{ repo: evil, file: evil, line: 1, kind: "live" }], rating: { score: 90, why: ["x"] } }), finding({ id: "unknown:x", outcome: "unknown", item: evil })]));
  assert.ok(!/<img|<script|onclick=|\son\w+="/i.test(html));
  assert.match(html, /default-src 'none'/);
  assert.ok(!/(?:src|href)="(?!https:\/\/)/.test(html));
  const links = page(scan([bad({ severity: "LOW", listed: true }, { source_url: "javascript:alert(1)", rating: { score: 1, why: [] } })]));
  assert.ok(!links.includes("javascript:"));
});

test("page: grouped by project, worst first, and what couldn't be checked stands apart", () => {
  const html = page(scan([bad({ severity: "LOW", listed: true }, { scopes: ["quiet"], rating: { score: 20, why: [] } }), bad({ severity: "CRITICAL", listed: true }, { id: "security:npm:b@1.0.0", scopes: ["loud"], rating: { score: 90, why: [] } }), finding({ id: "unknown:osv", outcome: "unknown", item: "osv" })]));
  assert.ok(html.indexOf("<h3>loud (1)") < html.indexOf("<h3>quiet (1)"));
  assert.ok(html.indexOf("<h3>quiet (1)") < html.indexOf("<h2>Could not check (1)"));
  assert.match(html, /1 thing could not be checked, and has no score/);
});

test("report: counts, the first five and the reasons, and the page is only yours", () => {
  const s = scan([90, 80, 70, 40, 30, 5].map((n, i) => bad({ severity: "HIGH", listed: true }, { id: `security:npm:p${i}@1.0.0`, item: `p${i}`, rating: { score: n, why: ["because"] } })));
  const text = summary(s).join("\n");
  assert.match(text, /Look now: 2, This week: 1, With the next update: 2, Low: 1/);
  assert.ok(text.includes("p4") && !text.includes("p5"));
  const to = savePage(s);
  assert.ok(existsSync(to));
  assert.equal(statSync(to).mode & 0o077, 0);
  assert.match(readFileSync(to, "utf8"), /<!DOCTYPE html>/);
  assert.match(digest(s), /Score: 90 of 100, look now \(because\)/);
  assert.ok(!digest(scan([finding({ outcome: "unknown" })])).includes("Scores:"));
});

test("page: the font and the logo are inside it, so it loads nothing, and no label has the brand red", () => {
  const html = page(scan([bad({ severity: "CRITICAL", listed: true }, { scopes: ["a"], rating: { score: 90, why: [] } })]));
  assert.match(html, /@font-face\{font-family:Archivo;[^}]*url\(data:font\/woff2;base64,/);
  assert.deepEqual((html.match(/url\((?!data:)[^)]*\)|\ssrc="[^"]*"|@import/g) ?? []), []);
  assert.match(html, /<svg class="logo"/);
  assert.doesNotMatch(html.match(/\.now\{[^}]*\}/)![0], /brand|accent|e4002b/);
});

test("page: every finding says its type and how soon to look in words, and what couldn't be checked has neither", () => {
  const k = (id: string, check: Finding["check"], outcome: Finding["outcome"] = "notice") => kindOf(finding({ id, check, outcome }));
  assert.deepEqual([k("security:npm:a@1.0.0", "package", "security"), k("secret:/x/a:f:k", "code"), k("keys:a.com", "site"), k("left:history:x", "computer"), k("login:/x/a:f", "code"), k("site:a.com", "site"), k("cloud:x", "cloud"), k("model:gpt-4", "api", "deadline"), k("major:a", "package"), k("eol:cli:node", "tooling", "deadline"), k("update:plugin:a", "tooling", "update"), k("unknown:osv", "package", "unknown")],
    ["package", "key", "key", "key", "code", "web", "web", "old", "old", "old", "setup", undefined]);
  const html = page(scan([bad({ severity: "HIGH", listed: true }, { scopes: ["a"], rating: { score: 60, why: [] } }), finding({ id: "unknown:osv", outcome: "unknown", item: "osv" })]));
  assert.equal(html.match(/<span class="k">Vulnerable package<\/span>/g)!.length, 3, "the count, the first few and the list");
  assert.match(html, /<span class="s week">This week<b>60<\/b><\/span>/); assert.equal(html.match(/<span class="k">/g)!.length, 3);
});

test("report: when vulnerabilities couldn't be looked up, the counts say so first", () => {
  const part = scan([bad({ severity: "LOW", listed: true }, { rating: { score: 20, why: [] } }), finding({ id: "unknown:osv-part", outcome: "unknown", item: "x" })]), none = scan([finding({ id: "unknown:osv", outcome: "unknown", item: "x" })]);
  assert.match(summary(part)[0], /only partly/); assert.match(page(part), /only partly/);
  assert.match(summary(none)[0], /leave out every vulnerable package/); assert.match(page(none), /leave out every vulnerable package/);
  assert.doesNotMatch(page(scan([])), /looked up this time/);
});
