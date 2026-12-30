// Measures the checks of a project's own code on made-up projects. Each planted problem has to be found, and each harmless look-alike has to stay quiet.
// The projects are written by us, so a good result shows that a check does what we meant. It doesn't show how it does on your code: see README.md here.
import "../test/home.js";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkDatabases } from "../src/database.js";
import { readRepo } from "../src/repos.js";
import { checkRisky } from "../src/risky.js";

/** `want` is the finding a case must give, or null for a look-alike that must give none of that kind. */
export interface Case { check: string; name: string; want: string | null; files: Record<string, string> }
const M = "supabase/migrations/20250101000000_a.sql", M2 = "supabase/migrations/20250102000000_b.sql", R = "app/api/orders/[id]/route.ts";
const sql = (name: string, want: string | null, a: string, b?: string): Case => ({ check: "database", name, want, files: { [M]: a, ...(b ? { [M2]: b } : {}) } });
const fire = (name: string, want: string | null, rules: string): Case => ({ check: "firebase", name, want: want && "database:firebase", files: { "firestore.rules": `rules_version = '2';\nservice cloud.firestore {\n  match /databases/{db}/documents {\n${rules}\n  }\n}\n` } });
const one = (check: string, want: string | null) => (name: string, bad: boolean, file: string, body: string): Case => ({ check, name, want: bad ? want : null, files: { [file]: body } });
const front = one("front", "front"), env = one("env", "env:shared"), html = one("html", "html:note"), record = one("record", "record:note"), cross = one("cross", "cross:open");
const T = "create table notes (id int, user_id uuid, body text);", RLS = "alter table notes enable row level security;";
// Made in pieces, so that this file never looks like it holds a key.
const KEY = "Zk4v9Qw2" + "Lr8Tn1Xc6" + "Bp3Hs7Yd";
const GET = (body: string, top = "") => `import { db } from "@/lib/db";\n${top}\nexport async function GET(req: Request, { params }: { params: { id: string } }) {\n${body}\n}\n`;

export const cases: Case[] = [
  sql("a table without row level security", "database:off", T),
  sql("switched on, then off again later", "database:off", `${T}${RLS}`, "alter table public.notes disable row level security;"),
  sql("a quoted name with public in front", "database:off", `create table if not exists "public"."Order Items" ("id" bigint not null);`),
  sql("signed-in people keep access after anon loses it", "database:off", T, "revoke all on notes from anon;"),
  { check: "database", name: "a new table that only its date keeps closed", want: "database:new", files: { "supabase/migrations/20261104000000_a.sql": T } },
  { check: "database", name: "a new table that was given access", want: "database:off", files: { "supabase/migrations/20261104000000_a.sql": `${T}grant all on notes to anon;` } },
  { check: "database", name: "a new table with its own rows only", want: null, files: { "supabase/migrations/20261104000000_a.sql": `${T}${RLS}grant select on notes to authenticated;create policy own on notes using (auth.uid() = user_id);` } },
  sql("a policy that lets everyone change", "database:write", `${T}${RLS}create policy "all" on notes using (true);`),
  sql("everyone who signs up can delete", "database:write", `${T}${RLS}create policy d on notes for delete to authenticated using (true);`),
  sql("email addresses that everyone can read", "database:read", "create table profiles (id uuid, email text);alter table profiles enable row level security;create policy r on profiles for select using (true);"),
  sql("a phone column added later", "database:read", "create table people (id uuid);alter table people enable row level security;create policy r on people for select using ( (true) );", "alter table people add column phone_number text;"),
  sql("only your own rows", null, `${T}${RLS}create policy own on notes using (auth.uid() = user_id);`),
  sql("switched on in a later file", null, T, "ALTER TABLE ONLY public.notes ENABLE ROW LEVEL SECURITY;"),
  sql("a table that was dropped", null, T, "drop table if exists notes cascade;"),
  sql("a schema that isn't served", null, "create table private.notes (id int);"),
  sql("a public price list", null, "create table prices (id int, amount int);alter table prices enable row level security;create policy r on prices for select using (true);"),
  sql("a contact form that anyone may add to", null, "create table leads (id int, email text);alter table leads enable row level security;create policy i on leads for insert to anon with check (true);"),
  sql("a policy that was replaced", null, `${T}${RLS}create policy p on notes using (true);`, `drop policy p on notes;create policy p on notes using (auth.uid() = user_id);`),
  sql("access taken away from both roles", null, T, "revoke all on table notes from anon, authenticated;"),
  sql("only the server may", null, `${T}${RLS}create policy s on notes to service_role using (true);`),
  sql("a comment that shows the mistake", null, `${T}${RLS}\n-- create policy bad on notes using (true);\n/* alter table notes disable row level security; */`),

  fire("everything open", "x", "    match /{document=**} { allow read, write: if true; }"),
  fire("everything open to whoever signs up", "x", "    match /{document=**} { allow read, write: if request.auth != null; }"),
  fire("test mode that has not run out", "x", "    match /{document=**} { allow read, write: if request.time < timestamp.date(2099, 1, 1); }"),
  fire("a list of users that everyone can read", "x", "    match /users/{id} { allow read; allow write: if request.auth.uid == id; }"),
  { check: "firebase", name: "an open Realtime Database", want: "database:firebase", files: { "database.rules.json": '{ "rules": { ".read": true, ".write": true } }' } },
  fire("your own document only", null, "    match /users/{id} { allow read, write: if request.auth.uid == id; }"),
  fire("test mode that has run out", null, "    match /{document=**} { allow read, write: if request.time < timestamp.date(2020, 1, 1); }"),
  fire("a blog that everyone can read", null, "    match /posts/{id} { allow read: if true; allow write: if request.auth.token.admin == true; }"),
  fire("closed", null, "    match /{document=**} { allow read, write: if false; }"),
  { check: "firebase", name: "a closed Realtime Database", want: null, files: { "database.rules.json": '{ "rules": { "users": { "$uid": { ".read": "$uid === auth.uid", ".write": "$uid === auth.uid" } } } }' } },

  front("a Supabase admin key in Next.js", true, "lib/db.ts", "const k = process.env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY!;"),
  front("an OpenAI key in Vite", true, "src/ai.ts", "const k = import.meta.env.VITE_OPENAI_API_KEY;"),
  front("a Stripe secret in Expo", true, "app/pay.tsx", "fetch(url, { headers: { a: process.env.EXPO_PUBLIC_STRIPE_SECRET_KEY } })"),
  front("a client secret in a deploy file", true, "docker-compose.yml", "environment:\n  REACT_APP_GOOGLE_CLIENT_SECRET: x"),
  front("the public Supabase key", false, "lib/db.ts", "const k = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;"),
  front("the public Stripe key", false, "lib/pay.ts", "const k = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY!;"),
  front("a secret that stays on the server", false, "lib/ai.ts", "const k = process.env.OPENAI_API_KEY;"),
  front("a public Firebase key and a map key", false, "src/fb.ts", "x(import.meta.env.VITE_FIREBASE_API_KEY, import.meta.env.VITE_MAPBOX_TOKEN)"),

  env("a session secret in .env", true, ".env", `SESSION_SECRET=${KEY}\n`),
  env("a database password in .env.production", true, "web/.env.production", `DATABASE_URL="postgres://app:${KEY}@db.acme.dev/app"\n`),
  env("a sample file", false, ".env.example", `SESSION_SECRET=${KEY}\n`),
  env("stand-ins", false, ".env", "SESSION_SECRET=your-secret-goes-here\nAPI_TOKEN=changeme-changeme\nDB_PASSWORD=super-secret-password\n"),
  env("public settings only", false, ".env", "NEXT_PUBLIC_API_URL=https://api.acme.dev\nVITE_POSTHOG_KEY=phc_abcdefghijklmnop\n"),
  env("encrypted values", false, ".env", "SESSION_SECRET=encrypted:BDqDBibm4wsYqMpCjTQ6BsDHmMadg9K3dAt+Z9HPMfLEIRVN\n"),
  env("a database on your own computer", false, ".env", "DATABASE_URL=postgres://postgres:postgres@localhost:5432/app\n"),

  cross("whatever address asks, in Express", true, "server.js", "app.use(cors({ origin: true, credentials: true }));"),
  cross("the caller's address sent back by hand", true, "app/api/a/route.ts", `const origin = req.headers.get("origin");\nreturn new Response("", { headers: { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Credentials": "true" } });`),
  cross("everyone with cookies, in FastAPI", true, "main.py", `app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=True)`),
  cross("a list of addresses", false, "server.js", `app.use(cors({ origin: ["https://acme.dev"], credentials: true }));`),
  cross("open, but without a sign-in", false, "server.js", `app.use(cors({ origin: "*" }));`),
  cross("the caller's address after a check", false, "app/api/a/route.ts", `const origin = req.headers.get("origin");\nif (!allowed.includes(origin)) return;\nreturn new Response("", { headers: { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Credentials": "true" } });`),

  html("a comment in React", true, "components/C.tsx", "export const C = ({ c }) => <p dangerouslySetInnerHTML={{ __html: c.body }} />;"),
  html("a post in Vue", true, "src/P.vue", `<template><div v-html="post.body"></div></template>`),
  html("a message in Svelte", true, "src/M.svelte", "<p>{@html message.text}</p>"),
  html("cleaned in the same place", false, "components/C.tsx", "export const C = ({ c }) => <p dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(c.body) }} />;"),
  html("cleaned a line before", false, "components/C.tsx", "export function C({ c }) {\n  const clean = sanitizeHtml(c.body);\n  return <p dangerouslySetInnerHTML={{ __html: clean }} />;\n}"),
  html("data for search engines", false, "app/page.tsx", `export default () => <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />;`),
  html("your own fixed text", false, "app/page.tsx", "const INTRO = `<b>Hi</b>`;\nexport default () => <p dangerouslySetInnerHTML={{ __html: INTRO }} />;"),

  record("Prisma, by ID only", true, R, GET("  return Response.json(await prisma.order.findUnique({ where: { id: params.id } }));")),
  record("the Supabase admin client, by ID only", true, R, GET(`  const { data } = await supabaseAdmin.from("orders").select("*").eq("id", params.id).single();\n  return Response.json(data);`)),
  record("Prisma, with the owner in the query", false, R, GET("  const session = await auth();\n  return Response.json(await prisma.order.findFirst({ where: { id: params.id, userId: session.user.id } }));")),
  record("the owner compared afterwards", false, R, GET("  const o = await prisma.order.findUnique({ where: { id: params.id } });\n  if (o.ownerId !== (await getUser()).id) return new Response(null, { status: 404 });\n  return Response.json(o);")),
  record("a Supabase client that follows row level security", false, R, GET(`  const { data } = await supabase.from("orders").select("*").eq("id", params.id).single();\n  return Response.json(data);`)),
];

/** The findings of one case, as "kind" or "kind:which". */
export function run(c: Case): string[] {
  const dir = mkdtempSync(join(tmpdir(), "watch-eval-"));
  try {
    for (const [f, body] of Object.entries(c.files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), body); }
    if (c.check === "env") { execFileSync("git", ["-C", dir, "init", "-q"]); execFileSync("git", ["-C", dir, "add", "-f", "."]); }
    const repo = readRepo(dir);
    return [...checkDatabases([repo]), ...checkRisky([repo])].map((f) => (f.id.startsWith("front:") ? "front" : `${f.id.split(":")[0]}:${f.id.split(":").pop()}`));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export function measure() {
  const kinds = [...new Set(cases.map((c) => c.check))];
  const results = cases.map((c) => { const got = run(c); return { ...c, got, right: c.want ? got.includes(c.want) : got.length === 0 }; });
  return { results, table: kinds.map((check) => { const of = results.filter((r) => r.check === check), bad = of.filter((r) => r.want), fine = of.filter((r) => !r.want); return { check, planted: bad.length, found: bad.filter((r) => r.right).length, harmless: fine.length, "false alarms": fine.filter((r) => !r.right).length }; }) };
}

if (process.argv[1]?.endsWith("checks.mts")) {
  const { results, table } = measure(), sum = (k: "planted" | "found" | "harmless" | "false alarms") => table.reduce((n, r) => n + r[k], 0);
  console.table(table);
  for (const r of results) if (!r.right) console.log(`${r.want ? "Missed" : "False alarm"}: ${r.check}, ${r.name}. Got: ${r.got.join(", ") || "nothing"}`);
  const found = sum("found") / sum("planted"), wrong = sum("false alarms") / sum("harmless");
  console.log(`Found ${sum("found")} of ${sum("planted")} planted problems (goal: at least 90%). ${sum("false alarms")} false alarms on ${sum("harmless")} harmless look-alikes (goal: at most 5%).`);
  process.exitCode = found >= 0.9 && wrong <= 0.05 ? 0 : 1;
}
