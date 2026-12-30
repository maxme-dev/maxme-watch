import "./home.js";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { cases, run } from "../evals/checks.mjs";
import { checkDatabases, openJson, openRules, openTables, statements } from "../src/database.js";
import { route } from "../src/fix.js";
import { kindOf, who } from "../src/page.js";
import { readRepo } from "../src/repos.js";
import { checkRisky, crossSite, rawHtml } from "../src/risky.js";
import { rate } from "../src/score.js";
import type { Finding } from "../src/types.js";

const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
function project(files: Record<string, string>, git = false): Finding[] {
  const d = mkdtempSync(join(tmpdir(), "watch-risky-")); made.push(d);
  for (const [f, body] of Object.entries(files)) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), body); }
  if (git) execFileSync("git", ["-C", d, "init", "-q"]);
  const r = readRepo(d);
  return [...checkDatabases([r]), ...checkRisky([r])];
}
const SECRET = "Zk4v9Qw2" + "Lr8Tn1Xc6Bp3Hs7Yd";

test("every case of the evaluation comes out as it should", () => {
  for (const c of cases) { const got = run(c); assert.ok(c.want ? got.includes(c.want) : !got.length, `${c.check}, ${c.name}: ${got.join(", ") || "nothing"}`); }
});

test("database: statements keep their line, and functions and quotes stay in one piece", () => {
  const s = statements("-- a; b\ncreate table a (x text default 'a;b');\n\ndo $$ begin select 1; end $$;\nselect 1");
  assert.deepEqual(s.map((x) => x.line), [2, 4, 5]);
  assert.match(s[1].text, /select 1; end/);
});

test("database: rules built for all tables at once call none of them open", () => {
  const t = "create table a (id int);";
  assert.equal(openTables([{ file: "m/20250101_a.sql", body: t }]).length, 1);
  assert.deepEqual(openTables([{ file: "m/20250101_a.sql", body: `${t} do $$ declare r record; begin for r in select tablename from pg_tables loop execute format('alter table %I enable row level security', r.tablename); end loop; end $$;` }]), []);
});

test("database: a stricter policy next to an open one can still keep people out", () => {
  const t = "create table a (id int);alter table a enable row level security;create policy p on a using (true);";
  assert.equal(openTables([{ file: "m/20250101_a.sql", body: t }])[0].what, "write");
  assert.deepEqual(openTables([{ file: "m/20250101_a.sql", body: `${t}create policy q on a as restrictive using (auth.uid() = id);` }]), []);
});

test("database: examples and tests are left out, and the finding names tables and lines", () => {
  const sql = "\ncreate table notes (id int);", name = "supabase/migrations/20250101000000_a.sql";
  assert.deepEqual(project({ [`examples/x/${name}`]: sql, [`tests/${name}`]: sql }), []);
  const [f] = project({ [name]: sql });
  assert.deepEqual(f.entries, ["notes"]); assert.equal(f.matches![0].line, 2); assert.match(f.next!, /live database can differ/);
});

test("firebase: the sentence names the worst rule, with who it lets in", () => {
  const rules = "service firebase.storage { match /b/{bucket}/o { match /{all=**} { allow read; allow write: if request.auth.uid != null; } } }";
  assert.deepEqual(openRules(rules).map((r) => [r.what, r.who]), [["read", "anyone"], ["write", "anyone who signs up"]]);
  assert.match(project({ "storage.rules": rules })[0].change, /^Firebase rules let anyone who signs up change everything$/);
  assert.equal(openJson('{ "rules": { "users": { ".read": "auth != null" } } }')[0].who, "anyone who signs up");
  assert.match(project({ "database.rules.json": "not json" })[0].id, /^unknown:database:/, "said, not skipped");
});

test(".env: a file that git would take along is found before the commit, an ignored one is not, and the key is never shown", () => {
  const body = { ".env": `API_SECRET=${SECRET}\n` };
  const [f] = project(body, true);
  assert.match(f.id, /^env:.*:open$/); assert.doesNotMatch(JSON.stringify(f), new RegExp(SECRET));
  assert.deepEqual(project({ ...body, ".gitignore": ".env*\n" }, true), []);
  assert.deepEqual(project(body), [], "no git, so nothing is shared");
});

test("other websites: \"*\" with cookies is only a note, because browsers refuse it", () => {
  assert.deepEqual(crossSite(`h("Access-Control-Allow-Origin", "*"); h("Access-Control-Allow-Credentials", "true");`), [{ line: 1, sure: false }]);
  assert.deepEqual(crossSite(`// cors({ origin: true, credentials: true })`), []);
});

test("text as code: a note from a person who looked at it is respected", () => {
  assert.deepEqual(rawHtml("<p dangerouslySetInnerHTML={{ __html: a.b }} />", ".tsx"), [1]);
  assert.deepEqual(rawHtml("{/* sanitized on the server */}\n<p dangerouslySetInnerHTML={{ __html: a.b }} />", ".tsx"), []);
});

test("every new kind has a score, someone who fixes it, and is never fixed without asking", () => {
  const f = (id: string): Finding => ({ id, check: "code", item: "x", change: "x", outcome: "security", action: "review", checked_at: "2026-12-30", confidence: "low" });
  const score = (id: string) => rate(f(id), { sites: [], open: new Map() })?.score;
  assert.deepEqual(["database:/a:off", "database:/a:write", "database:/a:firebase", "database:/a:read", "database:/a:new", "front:/a:VITE_X_SECRET_KEY", "env:/a:shared", "env:/a:open", "cross:/a:open", "cross:/a:note", "html:/a:note", "record:/a:note"].map(score), [75, 75, 75, 70, 35, 80, 60, 50, 60, 20, 40, 50]);
  for (const k of ["database:/a:off", "front:/a:X", "env:/a:shared", "cross:/a:open", "html:/a:note", "record:/a:note"]) assert.equal(route(f(k)).kind, "hand");
  assert.equal(who(f("env:/a:shared")), "you"); assert.equal(kindOf(f("front:/a:X")), "key"); assert.equal(kindOf(f("database:/a:off")), kindOf(f("route:/a:open")));
});
