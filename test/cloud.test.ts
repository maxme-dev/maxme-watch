import "./home.js";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { checkClouds, findCloud, isCloud, type Ask } from "../src/cloud.js";
import { daily } from "../src/daily.js";
import { route } from "../src/fix.js";
import { readRepo } from "../src/repos.js";
import { address, checkRoutes, covers, openRoutes } from "../src/routes.js";
import { fingerprint, loadConfig, loadDaily, saveBaseline, saveConfig, saveScan, stateDir, type Cloud } from "../src/state.js";
import type { Finding } from "../src/types.js";

const made: string[] = [mkdtempSync(join(tmpdir(), "watch-state-"))];
process.env.MAXME_WATCH_DIR = made[0]; // Its own state: test files run at the same time.
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
function folder(files: Record<string, string>): string {
  const d = mkdtempSync(join(tmpdir(), "watch-")); made.push(d);
  for (const [f, body] of Object.entries(files)) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), body); }
  return d;
}
const REF = "abcdefghijklmnopqrst", SUPA: Cloud = { kind: "supabase", id: REF, name: "demo" }, VER: Cloud = { kind: "vercel", id: "acme", name: "acme" };
const says = (out: unknown, err = ""): Ask => async () => ({ found: true, out: typeof out === "string" ? out : JSON.stringify(out), err });
// The shape supabase 3.8.0 prints.
const issue = (id: string, severity: string, details: string[]) => ({ id, title: `T ${id}`, description: "d", severity, category: "security", source: "lint", docs_url: `https://supabase.com/docs/x?lint=${id}`, affected: details.map((detail) => ({ id: id + detail, resource: { type: "table", name: "t", schema: "public" }, detail, severity })) });
const complete = [{ type: "security", status: "complete" }];

test("Supabase: one finding per kind of problem, and only critical ones are alarms", async () => {
  const seen: string[][] = [], exec: Ask = async (cmd, args) => { seen.push([cmd, ...args]); return says({ issues: [issue("rls_disabled_in_public", "critical", ["Table `public.a` is public"]), issue("rls_enabled_no_policy", "info", Array.from({ length: 57 }, (_, i) => `Table t${i}`))], checks: complete })(cmd, args); };
  const r = await checkClouds([SUPA], exec);
  assert.deepEqual(seen, [["supabase", "issues", `--remote=${REF}`, "--type", "security", "--output-format", "json"]]);
  assert.deepEqual(r.map((f) => [f.outcome, f.entries!.length]), [["security", 1], ["notice", 57]]);
  assert.equal(route(r[0]).kind, "no");
  const more = await checkClouds([SUPA], says({ issues: [issue("rls_disabled_in_public", "critical", ["Table `public.a` is public", "Table `public.b` is public"])], checks: complete }));
  assert.notEqual(fingerprint(r[0]), fingerprint(more[0]), "a hidden finding comes back when another table joins it");
});

test("cloud accounts: anything but a complete answer is never read as fine", async () => {
  const cases: [Cloud, Ask, RegExp][] = [
    [SUPA, async () => ({ found: false, out: "", err: "" }), /isn't installed/],
    [SUPA, says({ _tag: "Error", error: { code: "DbAdvisorsNotLoggedInError", message: "Access token not provided." } }), /supabase login/],
    [SUPA, says({ issues: [], checks: [{ type: "security", status: "unavailable" }] }), /could not finish/],
    [SUPA, says({ issues: [] }), /could not finish/],
    [SUPA, says("", "error: unknown command 'issues'"), /Update it/],
    [VER, says({ status: "error", reason: "login_required", message: "You're not logged in." }), /vercel login/],
    [VER, says({ status: "error", reason: "not_authorized", message: "x" }), /may not read/],
    [VER, says({ report: {} }), /none of the checks/],
    [VER, says("<html>"), /no answer Watch can read/],
  ];
  for (const [c, exec, want] of cases) { const r = await checkClouds([c], exec); assert.deepEqual(r.map((f) => f.outcome), ["unknown"]); assert.match(r[0].change, want); }
  assert.deepEqual(await checkClouds([SUPA], says({ issues: [], checks: complete })), []);
});

test("Vercel: counts people and tokens without naming them, and says which checks gave no answer", async () => {
  const ok = { computedAt: 1, violationsCount: 0, samples: [] }, all = Object.fromEntries(["members-too-many-owners", "pats-no-expiration", "env-vars-creds-instead-of-oidc", "depl-no-git-fork-protection", "proj-no-preview-depl-protection", "env-vars-non-sensitive-stale"].map((k) => [k, ok]));
  const r = await checkClouds([VER], says({ report: { ...all, "members-no-mfa": { violationsCount: 1, samples: [{ label: "ann@acme.test" }] }, "env-vars-non-sensitive": { violationsCount: 2, truncated: true, samples: [{ label: "site", samples: [{ label: "DB_URL" }, { label: "A" }, { label: "A" }] }] }, "env-vars-exposed-web-app-fwk": { unavailable: true, unavailableReason: "insufficient_permissions" } }, mutes: [] }));
  assert.ok(!JSON.stringify(r).includes("ann@"));
  assert.deepEqual(r.map((f) => f.outcome), ["notice", "notice", "unknown"]);
  assert.match(r[1].change, /^2\+ /); assert.deepEqual(r[1].entries, ["site / A", "site / DB_URL"]);
  assert.match(r[2].change, /may not read env-vars-exposed-web-app-fwk/);
});

test("adding a cloud account: finds the project by name, and odd names never reach the tool", async () => {
  const two = says({ projects: [{ ref: REF, name: "demo" }, { ref: "b".repeat(20), name: "other" }], message: "" });
  assert.deepEqual(await findCloud("supabase", "demo", two), SUPA);
  assert.match(String(await findCloud("supabase", "nope", two)), /demo \(abcdefghijklmnopqrst\)/);
  let ran = false; const spy: Ask = async () => { ran = true; return { found: true, out: "{}", err: "" }; };
  assert.equal(typeof (await findCloud("vercel", "--token", spy)), "string"); assert.ok(!ran);
  assert.ok(!isCloud("supabase", "--debug") && !isCloud("aws", "x"));
  mkdirSync(stateDir(), { recursive: true }); writeFileSync(join(stateDir(), "config.json"), JSON.stringify({ clouds: [SUPA, { kind: "vercel", id: "--token" }, { kind: "aws", id: "x" }] }));
  assert.deepEqual(loadConfig().clouds, [SUPA]);
});

test("daily check: a cloud account that can't be read keeps its known alarms", async () => {
  const old: Finding = { id: `cloud:supabase:${REF}:rls_disabled_in_public`, check: "cloud", item: "x", change: "x", outcome: "security", action: "review", checked_at: "2026-12-01" }, at = "2026-12-01T00:00:00.000Z";
  saveBaseline({}); saveConfig({ ...loadConfig(), daily: true }); saveScan({ at, findings: [old], notes: [], firstRun: false, ignored: 0 });
  const failed = await checkClouds([SUPA], says(""));
  await daily("/", { online: async () => true, changed: async () => undefined, scan: async () => ({ at: new Date().toISOString(), findings: failed, notes: [], firstRun: false, ignored: 0 }) });
  assert.ok(loadDaily()!.findings.some((f) => f.id === old.id));
});

const POST = (body: string) => `export async function POST(request: Request) {\n  ${body}\n}\n`;
test("API addresses: flags ones that act with no check, and leaves the rest alone", () => {
  const act = "await db.orders.insert({ a: 1 })", found = (files: Record<string, string>) => openRoutes(readRepo(folder(files))).map((x) => `${x.path} ${x.file}:${x.line}`);
  assert.deepEqual(found({ "app/(shop)/api/orders/[id]/route.ts": `// requireAdmin()\n${POST(act)}` }), ["POST /api/orders/[id] app/(shop)/api/orders/[id]/route.ts:2"], "a check in a comment is no check");
  assert.equal(found({ "src/pages/api/orders.ts": `export default async function handler(req, res) { ${act} }` }).length, 1);
  assert.equal(found({ "app/api/mail/route.ts": POST("await resend.emails.send({})") }).length, 1);
  assert.equal(found({ "app/api/user/route.ts": POST(`const u = await getUserByEmail(x); ${act}`) }).length, 1, "looking a user up is not checking the caller");
  for (const acts of ["await sql`INSERT INTO orders VALUES (1)`", "await stripe.checkout.sessions.create({})", 'await fetch(url, { method: "POST", body })', `if (!isAdminSessionConfigured()) return no()\n  ${act}`]) assert.equal(found({ "app/api/orders/route.ts": POST(acts) }).length, 1, acts);
  for (const check of ["await requireAdmin(request)", "const s = await auth()", "const { data } = await supabase.auth.getUser()", "const s = await getServerSession(options)", 'if (request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return no()', "stripe.webhooks.constructEvent(a, b, c)", "if (!(await verifySignature(request))) return no()"])
    assert.deepEqual(found({ "app/api/orders/route.ts": POST(`${check}\n  ${act}`) }), [], check);
  assert.deepEqual(found({ "app/api/login/route.ts": POST(act), "app/api/contact/route.ts": POST(act), "app/api/ping/route.ts": POST("return Response.json({ ok: true })"), "app/api/x/route.test.ts": POST(act), "app/api/orders/route.ts": `export async function GET() { ${act} }` }), []);
  const mid = (m: string) => `export async function middleware(r) { if (!(await getSession(r))) return no() }\nexport const config = { matcher: ${m} }\n`;
  assert.deepEqual(found({ "middleware.ts": mid('["/api/:path*"]'), "app/api/orders/route.ts": POST(act) }), []);
  assert.equal(found({ "middleware.ts": mid('["/((?!api|_next/static).*)"]'), "app/api/orders/route.ts": POST(act) }).length, 1, "middleware that skips /api checks nothing there");
  const fn = { "supabase/functions/pay/index.ts": `Deno.serve(async () => { ${act} })`, "supabase/functions/safe/index.ts": `Deno.serve(async () => { ${act} })` };
  assert.deepEqual(found({ ...fn, "supabase/config.toml": "[functions.pay]\nverify_jwt = false\n\n[functions.safe]\nverify_jwt = true\n" }), ["Supabase function pay supabase/functions/pay/index.ts:1"]);
  const f = checkRoutes([readRepo(folder({ "app/api/orders/route.ts": POST(act) }))])[0];
  assert.deepEqual([f.outcome, f.confidence, route(f).kind], ["notice", "low", "hand"]);
});

test("API addresses: the address Next.js gives a file, and what a middleware covers", () => {
  assert.equal(address("web/src/app/(a)/api/@slot/x/route.ts"), "/api/x");
  assert.equal(address("pages/api/index.ts"), "/api"); assert.equal(address("lib/route.ts"), null);
  const c = (m: string) => covers(`auth()\nexport const config = {\n  matcher: ${m},\n}\n`, "/api/a/b");
  assert.ok(covers("auth()", "/api/a") && c('"/api/:path*"') && c('["/x", "/((?!_next|favicon.ico).*)"]'));
  assert.ok(!c('["/admin/:path*"]') && !c('["/((?!api|_next).*)"]') && !covers("log()", "/api/a"));
  const m = (body: string) => covers(`export async function middleware(req) {\n  const { pathname } = req.nextUrl;\n${body}\n}\nexport const config = { matcher: ["/((?!_next).*)"] };\n`, "/api/a/b");
  assert.ok(!m('if (pathname.startsWith("/admin/")) await requireAdmin(req)'), "a check for other pages protects nothing here");
  assert.ok(m('if (pathname.startsWith("/api/a")) await requireAdmin(req)') && !m('if (pathname.startsWith("/api/ab")) await requireAdmin(req)'));
  const open = (list: string) => covers(`const PUBLIC_PATHS = [${list}];\nexport async function middleware(req) {\n  if (PUBLIC_PATHS.includes(req.nextUrl.pathname)) return;\n  await getSession(req);\n}\n`, "/api/a/b");
  assert.ok(open('"/", "/login"') && !open('"/login", "/api/a/b"'));
  assert.ok(!covers(`const adminPublicPaths = ["/admin", "/admin/verify"];\nexport async function middleware(req) {\n  const { pathname } = req.nextUrl;\n  if (pathname.startsWith("/admin/") && !adminPublicPaths.includes(pathname)) { if (!(await verifyAdminSession(req))) return no() }\n}\nexport const config = { matcher: ["/((?!_next).*)"] };\n`, "/api/a/b"), "a public list for one section says nothing about the rest");
  assert.ok(m("const s = await getSession(req); if (!s) return go(`/login?next=${pathname}`)"));
});
