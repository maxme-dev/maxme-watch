import "./home.js";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { accept } from "../src/approve.js";
import { daily, news } from "../src/daily.js";
import { checkExposed, probes } from "../src/exposed.js";
import { projects, route } from "../src/fix.js";
import { approveInForms } from "../src/forms.js";
import { allow, checkScripts, choose, codeFrom, ownScripts, place, readPages, scriptsKey } from "../src/pages.js";
import { checkKeys } from "../src/sitekeys.js";
import { brief, describe } from "../src/report.js";
import { checkSites, type Home } from "../src/sites.js";
import { fingerprint, loadBaseline, loadConfig, saveBaseline, saveConfig, saveDaily, saveScan, type Scan } from "../src/state.js";
import type { Finding } from "../src/types.js";

// Its own folder: test files run at the same time.
const dir = process.env.MAXME_WATCH_DIR = mkdtempSync(join(tmpdir(), "watch-sites-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const from = (html: string) => codeFrom(html, "https://www.acme.test/blog/", ["acme.test"]);
const home = (html: string): Home => ({ host: "acme.test", url: "https://www.acme.test/", html, whole: true });
const web = (pages: Record<string, string | number>) => (async (u: string) => {
  const hit = pages[u.replace("https://www.acme.test", "")] ?? 404;
  if (hit === 0) throw new Error("offline");
  return typeof hit === "number" ? new Response("", { status: hit }) : new Response(hit);
}) as unknown as typeof fetch;
const scanOf = (findings: Finding[]): Scan => ({ at: new Date().toISOString(), findings, notes: [], firstRun: false, ignored: 0 });
beforeEach(() => { saveBaseline({}); saveScan(scanOf([])); });

test("page code: outside addresses in every form a browser accepts, and none of the site's own", () => {
  assert.deepEqual(from(`<script src="/a.js"></script><script src=https://cdn.acme.test/b.js></script><script src="https://www.acme.test/c.js"></script>`), []);
  assert.deepEqual(from(`<SCRIPT async SRC='//evil.test/x'></SCRIPT>`), ["evil.test"]);
  assert.deepEqual(from(`<script/src="https:&#x2F;&#47;evil.test/x">`), ["evil.test"]);
  assert.deepEqual(from(`<script data-x="a>b" src="https://evil.test/x"></script>`), ["evil.test"]);
  assert.deepEqual(from(`<base href="https://evil.test/"><script src="x.js"></script>`), ["evil.test"]);
  assert.deepEqual(from(`<svg><script xlink:href="https://evil.test/x"/></svg>`), ["evil.test"]);
  assert.deepEqual(from(`<!--><script src="https://evil.test/x"></script>-->`), ["evil.test"]);
  assert.deepEqual(from(`<!-- <script src="https://old.test/x"></script> --><textarea><script src="https://sample.test/x"></script></textarea>`), []);
});

test("page code: inline code that loads more, but not links, pictures or data", () => {
  assert.deepEqual(from(`<script>var s=document.createElement("script");s.src="https://evil.test/go?x=1";</script>`), ["evil.test"]);
  assert.deepEqual(from(String.raw`<script>s.setAttribute("src","https:\/\/evil.test\/go")</script>`), ["evil.test"]);
  assert.deepEqual(from(String.raw`<script>s.src="\x68ttps://evil.test/go"</script>`), ["evil.test"]);
  assert.deepEqual(from(`<script type="module">import x from "https://evil.test/m"; import("https://two.test/n")</script>`), ["evil.test", "two.test"]);
  assert.deepEqual(from(`<script>(function(w,d,s,l,i){j.src='https://www.googletagmanager.com/gtm.js?id='+i})(window,document,'script','dataLayer','GTM-ABC123');</script>`), ["Google Tag Manager GTM-ABC123", "www.googletagmanager.com"]);
  assert.deepEqual(from(`<script type="application/ld+json">{"url":"https://schema.test/x.js"}</script><script>var a={link:"https://friend.test/page",img:"https://pics.test/a.png"}</script>`), []);
});

test("page code: code that unpacks itself keeps one name when only its texts and numbers differ", () => {
  const [a] = from(`<script>eval(atob("aGk="));var t=17</script>`), [b] = from(`<script>eval(atob("eW8="));var t=99</script>`);
  assert.match(a, /^code that unpacks itself \([0-9a-f]{8}\)$/);
  assert.equal(a, b);
  assert.deepEqual(from(`<script>var help="use eval(x) with care"</script>`), []);
  assert.match(from(`<script src="data:text/javascript,alert(1)"></script>`)[0], /unpacks itself/);
});

test("page code: a shared host counts per package, without the version", () => {
  const p = (u: string) => place(new URL(u));
  assert.equal(p("https://cdn.jsdelivr.net/npm/lib@1.2.3/dist/a.js"), "cdn.jsdelivr.net/npm/lib");
  assert.equal(p("https://cdn.jsdelivr.net/npm/@org/lib@2/a.js"), "cdn.jsdelivr.net/npm/@org/lib");
  assert.equal(p("https://cdn.jsdelivr.net/gh/someone/repo@main/a.js"), "cdn.jsdelivr.net/gh/someone/repo");
  assert.equal(p("https://cdn.jsdelivr.net/ghost/portal@~2.5/umd/portal.min.js"), "cdn.jsdelivr.net/ghost/portal");
  assert.equal(p("https://unpkg.com/lib@3/a.js"), "unpkg.com/lib");
  assert.equal(p("https://storage.googleapis.com/bucket/a.js"), "storage.googleapis.com/bucket");
  assert.equal(p("https://plain.test/any/path.js?v=1"), "plain.test");
});

test("page code: hostile pages don't stall the check", () => {
  const start = Date.now();
  for (const x of ["<script ", "<!--", "<script a=\"", "<style>", "<a href='"]) from(x.repeat(100_000));
  assert.ok(Date.now() - start < 5000, `${Date.now() - start} ms`);
});

test("pages: this site only, no files or sign-outs, each once, and a spread of the sitemap", () => {
  const got = choose("https://a.test/", ["/one", "/one/", "/one?x=1#y", "https://b.test/no", "/pic.png", "/logout", "/", "mailto:x@y.test", "/two.html"], ["https://a.test/two.html", "https://a.test/three"]);
  assert.deepEqual(got, ["https://a.test/one", "https://a.test/two.html", "https://a.test/three"]);
  const many = Array.from({ length: 100 }, (_, i) => `/p${i}`), map = Array.from({ length: 100 }, (_, i) => `/m${i}`);
  const some = choose("https://a.test/", many, map);
  assert.equal(some.length, 19);
  assert.ok(some.includes("https://a.test/p0") && some.includes("https://a.test/m0") && some.some((x) => /\/m[89]\d$/.test(x)));
  assert.equal(choose("https://a.test/", many, []).length, 19);
});

test("scripts: records a starting point, shows it until accepted, then speaks up only for something new", async () => {
  const links = `<a href="/post">x</a>`, tag = `<script src="https://stats.test/a.js"></script>`, bad = `<script src="https://evil.test/x"></script>`;
  const first = await checkScripts(home(links + tag), web({ "/post": tag }));
  assert.deepEqual(first.map((f) => [f.id, f.outcome, f.scripts]), [["scripts-start:acme.test", "notice", ["stats.test"]]]);
  assert.equal(await accept(first[0]), null);
  assert.deepEqual(await checkScripts(home(links + tag), web({ "/post": tag })), []);
  assert.deepEqual(await checkScripts(home(links), web({})), [], "a script that went away is no news");

  const [f, ...rest] = await checkScripts(home(links + tag), web({ "/post": tag + bad }));
  assert.equal(rest.length, 0);
  assert.deepEqual([f.id, f.outcome, f.scripts], ["scripts:acme.test", "security", ["evil.test"]]);
  assert.match(describe(f, 1), /Loads code from \(1\): “evil\.test, on \/post”/);
  assert.match(brief(f, 1), /evil\.test/);
  const [again] = await checkScripts(home(links + bad + `<script src="https://worse.test/x"></script>`), web({}));
  assert.notEqual(fingerprint(f), fingerprint(again), "hiding one must not hide the next");

  assert.equal(await accept(f), null);
  assert.deepEqual((await checkScripts(home(links + bad + `<script src="https://worse.test/x"></script>`), web({})))[0].scripts, ["worse.test"], "accepting allows only what was shown");
});

test("scripts: accepting a new one doesn't accept an unread starting point", async () => {
  allow("acme.test", ["old.test"], "first run");
  const fs = await checkScripts(home(`<script src="https://new.test/x"></script>`), web({}));
  assert.deepEqual(fs.map((f) => f.id), ["scripts:acme.test", "scripts-start:acme.test"]);
  await accept(fs[0]);
  assert.equal(loadBaseline()![scriptsKey("acme.test")].approved_by, "first run");
  await accept(fs[1]);
  assert.deepEqual(Object.keys(loadBaseline()![scriptsKey("acme.test")].files!).sort(), ["new.test", "old.test"]);
  assert.equal(loadBaseline()![scriptsKey("acme.test")].approved_by, "you");
});

test("scripts: pages that can't be read are said, and don't make a starting point", async () => {
  const fs = await checkScripts(home(`<a href="/a">a</a><a href="/b">b</a><script src="https://stats.test/a.js"></script>`), web({ "/a": 503, "/b": 0 }));
  assert.deepEqual(fs.map((f) => [f.id, f.outcome]), [["unknown:scripts:acme.test", "unknown"]]);
  assert.match(fs[0].change, /2 of 3 pages/);
  assert.equal(loadBaseline()![scriptsKey("acme.test")], undefined);
});

test("scripts: reads posts from a sitemap index, on the site's own address only", async () => {
  const seen: string[] = [], f = web({ "/sitemap.xml": "<sitemapindex><sitemap><loc>https://www.acme.test/sitemap-posts.xml</loc></sitemap><sitemap><loc>https://other.test/s.xml</loc></sitemap></sitemapindex>", "/sitemap-posts.xml": "<urlset><url><loc>https://www.acme.test/old</loc></url></urlset>", "/old": `<script src="https://evil.test/x"></script>` });
  const fs = await checkScripts(home(""), ((u: string) => { seen.push(u); return f(u); }) as unknown as typeof fetch);
  assert.deepEqual(fs[0].scripts, ["evil.test"]);
  assert.ok(seen.every((u) => u.startsWith("https://www.acme.test/")), seen.join());
});

test("scripts: in the form they are a kind that can run by itself, with the address in view", async () => {
  allow("acme.test", [], "you");
  saveScan(scanOf(await checkScripts(home(`<script src="https://one.test/x"></script>`), web({})).then(async (a) => [...a, { ...a[0], id: "changed:x", item: "x", check: "tooling" as const, new_powers: [], scripts: undefined }])));
  let shown = "";
  await approveInForms([], async (m) => { shown = m; return null; });
  assert.match(shown, /Can run or act by themselves:\n1\. website acme\.test: loads “one\.test, on \/”/);
});

test("public files: told apart from error pages by what they hold, and never quoted", async () => {
  const SECRET = "hunter2hunter2", files: Record<string, Buffer | string> = {
    "/.env": `# x\nDB_PASSWORD=${SECRET}\n`, "/.git/HEAD": "ref: refs/heads/main\n", "/backup.sql": `-- MySQL dump\nINSERT INTO users VALUES ('${SECRET}');`,
    "/www.acme.test.zip": "not a zip", "/acme.test.zip": Buffer.from([0x50, 0x4b, 3, 4, 0, 0]), "/backup.sql.gz": Buffer.from([0x1f, 0x8b, 8, 0]), "/db.sqlite3": "SQLite format 3\0rest", "/backups/": "<html><head><title>Index of /backups/</title>",
  };
  const s = createServer((q, r) => { const b = files[q.url!]; r.writeHead(200, { "content-type": b ? "application/octet-stream" : "text/html" }); r.end(b ?? "<!doctype html><title>App</title><script>DB_PASSWORD = 1</script>"); });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  const local = `http://127.0.0.1:${(s.address() as AddressInfo).port}`, f = ((u: string, i: RequestInit) => fetch(u.replace("https://www.acme.test", local), i)) as unknown as typeof fetch;
  try {
    const out = await checkExposed(home(""), f);
    assert.deepEqual(out.map((x) => [x.id, x.outcome]), [["files:acme.test", "security"]]);
    assert.deepEqual(out[0].entries!.map((e) => e.split(":")[0]), ["/.env", "/.git/HEAD", "/backup.sql", "/backup.sql.gz", "/acme.test.zip", "/db.sqlite3", "/backups/"]);
    assert.ok(!JSON.stringify(out).includes(SECRET));
    assert.equal(out[0].baselineKeys, undefined, "a leak can't be accepted");
    for (const k of Object.keys(files)) delete files[k];
    assert.deepEqual(await checkExposed(home(""), f), [], "a site that answers everything with its own page has no findings");
  } finally { s.close(); }
});

test("public files: a firewall or a dead site is not checked, and isn't pressed on", async () => {
  let n = 0;
  const wall = (async () => { n++; return new Response("", { status: 403, headers: { "cf-mitigated": "challenge" } }); }) as unknown as typeof fetch;
  const out = await checkExposed(home(""), wall), all = probes("www.acme.test").length;
  assert.deepEqual(out.map((x) => [x.id, x.outcome]), [["unknown:files:acme.test", "unknown"]]);
  assert.match(out[0].change, new RegExp(`${all} of ${all}`));
  assert.match(out[0].entries![0], /^\/\.env.*: a firewall stopped it$/);
  assert.ok(n < 8, String(n));
  assert.deepEqual(await checkExposed(home(""), web({})), []);
});

test("websites: the extra checks get the page a visitor ends up on, and are skipped when the site is down", async () => {
  const got: string[] = [], f = (async (u: string) => (u === "https://acme.com/" ? new Response(null, { status: 301, headers: { location: "https://www.acme.com/" } }) : u === "https://www.acme.com/" ? new Response("<head></head><body>end") : new Response("", { status: 503 }))) as unknown as typeof fetch;
  await checkSites(["https://acme.com", "https://down.com"], f, async (h) => { got.push(`${h.host} ${h.url} ${h.html}`); return []; });
  assert.deepEqual(got, ["acme.com https://www.acme.com/ <head></head><body>end"]);
});

test("daily check: a new script is news, and a site that is down can't clear it", async () => {
  const f = (id: string, outcome: Finding["outcome"]): Finding => ({ id, check: "site", item: "website acme.test", change: "x", outcome, action: "review", checked_at: "2026-12-28", scripts: ["evil.test"] });
  const ago = (d: number) => new Date(Date.now() - d * 864e5).toISOString(), look = (fs: Finding[]) => ({ online: async () => true, changed: async () => undefined, scan: async () => scanOf(fs) });
  saveConfig({ ...loadConfig(), daily: true });
  saveScan({ ...scanOf([]), at: ago(3) });
  saveDaily({ at: ago(1), findings: [f("scripts:acme.test", "security"), f("files:acme.test", "security")], told: [] });
  assert.equal(news().length, 2);
  await daily("/nowhere", look([f("unknown:site:acme.test", "unknown")]));
  assert.deepEqual(news().map((x) => x.id), ["scripts:acme.test", "files:acme.test"]);
});

test("fix: asks who added a script first, and never guesses the project", () => {
  const f = (id: string): Finding => ({ id, check: "site", item: "website acme.test", change: "x", outcome: "security", action: "review", checked_at: "2026-12-28" });
  assert.match(route(f("scripts:acme.test")).why, /whether they added this code/);
  assert.match(route(f("files:acme.test")).why, /replaces the keys/);
  assert.deepEqual(projects(f("scripts:acme.test"), ["/x/acme"]), []);
});

const STRIPE = "sk_" + "live_" + "9fQ2mZ7xLb4TnR8vKc3W", TEST = "sk_" + "test_" + "7hW3nB9qRz5LmX2vTd8K";
const jwt = (role: string) => ["eyJhbGciOiJIUzI1NiJ9", Buffer.from(JSON.stringify({ iss: "supabase", role })).toString("base64url"), "k3J9x2Lm8QpZ7vRt5WnB4cYh6"].join(".");

test("live keys: only scripts on the site's own address are read", () => {
  assert.deepEqual(ownScripts(`<script src="/a.js"></script><script src="https://cdn.test/b.js"></script><script src="https://static.acme.test/c.js"></script><link rel="modulepreload" href="/d.js"><link rel=preload as=script href=/e.js><link rel=stylesheet href=/f.css>`, "https://www.acme.test/blog/"),
    ["https://www.acme.test/a.js", "https://www.acme.test/d.js", "https://www.acme.test/e.js"]);
});

test("live keys: found in pages and scripts by kind and place, never by value", async () => {
  const seen: string[] = [], h = home(`<a href="/shop">x</a><script src="/app-3f2a9c81.js"></script><script src="https://cdn.test/x.js"></script>`);
  const site = web({ "/app-3f2a9c81.js": `var a="${STRIPE}",b="${jwt("anon")}",c={secret:"8fj29dkw02jf8s7dhq1l"},d="sk-loading-circle-fade-dot-animation-12"`, "/shop": `<script>self.x={"k":"${jwt("service_role")}","t":"${TEST}"}</script>` });
  const f = ((u: string) => { seen.push(u); return site(u); }) as unknown as typeof fetch, out = await checkKeys(h, await readPages(h, f), f);
  assert.deepEqual(out.map((x) => [x.id, x.outcome, x.entries]), [
    ["keys:acme.test", "security", ["Stripe live key, in /app-3f2a9c81.js", "Supabase service role key, in the page /shop"]],
    ["keys-test:acme.test", "notice", ["Stripe test key, in the page /shop"]],
  ]);
  assert.ok(!JSON.stringify(out).includes(STRIPE) && !JSON.stringify(out).includes(TEST) && !JSON.stringify(out).includes("k3J9x2"));
  assert.ok(seen.every((u) => u.startsWith("https://www.acme.test/")), seen.join());
  assert.equal(route(out[0]).kind, "hand");
  const named = (entries: string[]) => fingerprint({ ...out[0], entries });
  assert.equal(named(["Stripe live key, in /app-3f2a9c81.js"]), named(["Stripe live key, in /app-77aa01be.js and 2 more"]), "a new release is not a new problem");
  assert.notEqual(named(["Stripe live key, in the page /docs"]), named(["Stripe live key, in /app-3f2a9c81.js"]));
});

test("live keys: a script that sends elsewhere isn't followed, a missing one is no problem, an unread one is said", async () => {
  const seen: string[] = [], pages = [{ url: "https://www.acme.test/", html: `<script src="/away.js"></script><script src="/gone.js"></script><script src="/down.js"></script>` }];
  const f = (async (u: string) => { seen.push(u); return u.endsWith("/away.js") ? new Response(null, { status: 302, headers: { location: "https://other.test/x.js" } }) : new Response("", { status: u.endsWith("/gone.js") ? 404 : 503 }); }) as unknown as typeof fetch;
  const out = await checkKeys(home(""), pages, f);
  assert.deepEqual(out.map((x) => [x.id, x.change]), [["unknown:keys:acme.test", "Not checked for keys: 1 of 3 script files could not be read in full"]]);
  assert.equal(seen.length, 3);
});
