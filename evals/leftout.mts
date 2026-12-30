// What may stay hidden, and what has to come back: `npm run evals`. Runs in a folder of its own, never in your settings.
import "../test/home.js";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { checkModels } from "../src/api.js";
import { checkLogins, checkSecrets } from "../src/code.js";
import { checkDatabases } from "../src/database.js";
import { byList, notePlaces } from "../src/leftout.js";
import { readRepo } from "../src/repos.js";
import { checkPackages } from "../src/packages.js";
import { checkRisky } from "../src/risky.js";
import { checkRoutes } from "../src/routes.js";
import { fingerprint, isHidden, loadConfig, type Decision } from "../src/state.js";
import type { Finding } from "../src/types.js";

type Files = Record<string, string>;
/** `back`: a real, new problem that must be shown. Otherwise nothing real changed, and it must stay hidden. `id` starts the finding's id. */
export interface Case { how: "hidden by you" | "in the project's list"; name: string; id: string; back: boolean; before: Files; after?: Files; /** Another project. */ other?: Files; date?: string }

const by = "hidden by you" as const, list = "in the project's list" as const;
const HTML = 'export const A = () => <p dangerouslySetInnerHTML={{ __html: article }} />;\n', HTML2 = "export const B = () => (\n  <p\n    dangerouslySetInnerHTML={{\n      __html: article,\n    }}\n  />\n);\n";
const MODEL = 'export const model = "old-model-1";\n', FRONT = ["VITE", "OPENAI", "API", "KEY"].join("_"), USE = `export const a = import.meta.env.${FRONT};\n`;
const KEY = "Zk4v9Qw2" + "Lr8Tn1Xc6" + "Bp3Hs7Yd", KEY2 = "Wm5u8Rx3" + "Ks9Vo2Yd7" + "Cq4Jt6Ze", SECRET = (k: string) => `export const apiSecret = "${k}";\n`, SURE = "gh" + "p_" + "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5";
const ENV = (k: string) => `STRIPE_SECRET=${k}\n`, SQL = (t: string) => `create table ${t} (id int, body text);\n`;
const ROUTE = (text: string) => `export async function POST(req: Request) {\n  const to = new URL(req.url).searchParams.get("to");\n  await resend.emails.send({ to, text: "${text}" });\n  return Response.json({ ok: true });\n}\n`;
const PACK = (dev: boolean): Files => ({ "package.json": JSON.stringify({ [dev ? "devDependencies" : "dependencies"]: { "left-pack": "1.0.0" } }), "package-lock.json": JSON.stringify({ packages: { "node_modules/left-pack": { version: "1.0.0", ...(dev ? { dev: true } : {}) } } }) });
const put = (...of: object[]): Files => ({ ".maxwatch.json": JSON.stringify({ not_a_problem: of }) });
const says = { what: "html:note", file: "a.tsx", why: "Our own text" };

export const cases: Case[] = [
  // Hidden by a person: what is new or different comes back.
  { how: by, name: "the same model in another file", id: "model:", back: true, before: { "a.ts": MODEL }, after: { "b.ts": MODEL } },
  { how: by, name: "the same model in another project", id: "model:", back: true, before: { "a.ts": MODEL }, other: { "a.ts": MODEL } },
  { how: by, name: "the same line once more in the same file", id: "model:", back: true, before: { "a.ts": MODEL }, after: { "a.ts": MODEL + MODEL } },
  { how: by, name: "the model's line now does something else", id: "model:", back: true, before: { "a.ts": 'const prices = { "old-model-1": 3 };\n' }, after: { "a.ts": 'await ask({ model: "old-model-1" });\n' } },
  { how: by, name: "the model stops earlier", id: "model:", back: true, before: { "a.ts": MODEL }, date: "2027-02-01" },
  { how: by, name: "text shown as code in one more file", id: "html:", back: true, before: { "a.tsx": HTML }, after: { "b.tsx": HTML } },
  { how: by, name: "a visitor's text in the same place", id: "html:", back: true, before: { "a.tsx": HTML }, after: { "a.tsx": HTML.replace("article", "comment.body") } },
  { how: by, name: "the same, written over several lines", id: "html:", back: true, before: { "a.tsx": HTML2 }, after: { "a.tsx": HTML2.replace("article", "comment.body") } },
  { how: by, name: "one place replaced by another, so the number stays", id: "html:", back: true, before: { "a.tsx": HTML, "b.tsx": HTML }, after: { "b.tsx": "", "c.tsx": HTML } },
  { how: by, name: "a secret setting used in real code too", id: "front:", back: true, before: { "a.ts": USE }, after: { "src/app.ts": USE } },
  { how: by, name: "another key in the same file", id: "secret:", back: true, before: { "a.ts": SECRET(KEY) }, after: { "a.ts": SECRET(KEY) + SECRET(KEY2) } },
  { how: by, name: "the key was replaced by a new one", id: "secret:", back: true, before: { "a.ts": SECRET(KEY) }, after: { "a.ts": SECRET(KEY2) } },
  { how: by, name: "another key in an .env file", id: "env:", back: true, before: { ".env": ENV(KEY) }, after: { ".env": ENV(KEY) + "OTHER_TOKEN=" + KEY2 + "\n" } },
  { how: by, name: "one more open table", id: "database:", back: true, before: { "supabase/migrations/1_a.sql": SQL("notes") }, after: { "supabase/migrations/2_b.sql": SQL("orders") } },
  // These four, and the two marked below, were added after the first trial on real projects showed the gaps.
  { how: by, name: "the vulnerable version in another project", id: "security:", back: true, before: PACK(false), other: PACK(false) },
  { how: by, name: "a package that only tests used is now in the real app", id: "security:", back: true, before: PACK(true), after: PACK(false) },
  { how: by, name: "the code behind an open address changed", id: "route:", back: true, before: { "app/api/send/route.ts": ROUTE("hello") }, after: { "app/api/send/route.ts": ROUTE("await req.text()") } },
  { how: by, name: "one more open address", id: "route:", back: true, before: { "app/api/send/route.ts": ROUTE("hello") }, after: { "app/api/more/route.ts": ROUTE("hello") } },
  // Hidden by a person: nothing real changed.
  { how: by, name: "the vulnerable version is still in the same project", id: "security:", back: false, before: PACK(false), after: { "a.ts": MODEL } }, // added later
  { how: by, name: "a file next to an open address changed", id: "route:", back: false, before: { "app/api/send/route.ts": ROUTE("hello") }, after: { "a.ts": MODEL } }, // added later
  { how: by, name: "nothing changed", id: "html:", back: false, before: { "a.tsx": HTML } },
  { how: by, name: "the line moved down", id: "html:", back: false, before: { "a.tsx": HTML }, after: { "a.tsx": `import x from "x";\n\n// New\n${HTML}` } },
  { how: by, name: "the line got other spaces in front", id: "model:", back: false, before: { "a.ts": MODEL }, after: { "a.ts": `  ${MODEL}` } },
  { how: by, name: "one of two places is gone", id: "html:", back: false, before: { "a.tsx": HTML, "b.tsx": HTML }, after: { "b.tsx": "" } },
  { how: by, name: "another file changed", id: "front:", back: false, before: { "a.ts": USE }, after: { "b.ts": "export const x = 1;\n" } },
  { how: by, name: "the key's line moved", id: "secret:", back: false, before: { "a.ts": SECRET(KEY) }, after: { "a.ts": `// New\n${SECRET(KEY)}` } },
  { how: by, name: "one of two models' projects is gone", id: "model:", back: false, before: { "a.ts": MODEL, "b.ts": MODEL }, after: { "a.ts": "" } },
  // In the project's list: anything it doesn't name exactly is shown.
  { how: list, name: "a file that the list doesn't name", id: "html:", back: true, before: { "a.tsx": HTML, "b.tsx": HTML, ...put(says) } },
  { how: list, name: "more places in the file than the list says", id: "html:", back: true, before: { "a.tsx": HTML + HTML, ...put(says) } },
  { how: list, name: "another kind of problem in a listed file", id: "front:", back: true, before: { "a.tsx": HTML + USE, ...put(says) } },
  { how: list, name: "an entry without a reason", id: "html:", back: true, before: { "a.tsx": HTML, ...put({ ...says, why: "" }) } },
  { how: list, name: "a list that can't be read", id: "html:", back: true, before: { "a.tsx": HTML, ".maxwatch.json": "{ not_a_problem" } },
  { how: list, name: "a real key can't be put on the list", id: "secret:", back: true, before: { "a.ts": `const x = "${SURE}";\n`, ...put({ what: "secret:GitHub token", file: "a.ts", why: "Not real" }) } },
  { how: list, name: "an .env file can't be put on the list", id: "env:", back: true, before: { ".env": ENV(KEY), ...put({ what: "env:shared", file: ".env", why: "Not real" }) } },
  { how: list, name: "a list says nothing about another project", id: "model:", back: true, before: { "a.ts": MODEL, ...put({ what: "model:old-model-1", file: "a.ts", why: "An example" }) }, other: { "a.ts": MODEL } },
  { how: list, name: "a place that the list names", id: "html:", back: false, before: { "a.tsx": HTML, ...put(says) } },
  { how: list, name: "two places in one file, as the list says", id: "html:", back: false, before: { "a.tsx": HTML + HTML, ...put({ ...says, places: 2 }) } },
  { how: list, name: "two files, both on the list", id: "html:", back: false, before: { "a.tsx": HTML, "b.tsx": HTML, ...put(says, { ...says, file: "b.tsx" }) } },
  { how: list, name: "a setting that only an example names", id: "front:", back: false, before: { "a.ts": USE, ...put({ what: `front:${FRONT}`, file: "a.ts", why: "An example" }) } },
  { how: list, name: "a model in an example, and in a test", id: "model:", back: false, before: { "a.ts": MODEL, "test/a.test.ts": MODEL, ...put({ what: "model:old-model-1", file: "a.ts", why: "An example" }) } },
];

/** osv.dev and npm, as they answer for one package with a problem. */
const web = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url), ok = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { "content-type": "application/json" } });
  if (u.includes("querybatch")) return ok({ results: (JSON.parse(String(init?.body)) as { queries: unknown[] }).queries.map(() => ({ vulns: [{ id: "GHSA-aaaa-bbbb-cccc" }] })) });
  if (u.includes("osv.dev")) return ok({ id: "GHSA-aaaa-bbbb-cccc", summary: "A made-up problem", database_specific: { severity: "HIGH" }, affected: [{ package: { ecosystem: "npm", name: "left-pack" }, ranges: [{ type: "SEMVER", events: [{ introduced: "0" }, { fixed: "1.0.1" }] }] }] });
  return new Response("{}", { status: 404 });
}) as typeof fetch;

async function look(dirs: string[], id: string, date: string): Promise<Finding[]> {
  const repos = dirs.map((d) => readRepo(d));
  const all = [...checkModels(repos, [{ provider: "Acme", model_id: "old-model-1", shutdown_date: date, url: "https://acme.example" }] as never), ...checkSecrets(repos), ...checkLogins(repos), ...checkDatabases(repos), ...checkRisky(repos), ...checkRoutes(repos), ...(id === "security:" ? (await checkPackages(repos, loadConfig(), web)).findings : [])];
  const left = byList(all, repos).findings;
  notePlaces(left, repos);
  return left.filter((f) => f.id.startsWith(id) && f.outcome !== "ignore");
}
/** Whether the finding is shown at the end. */
export async function shown(c: Case): Promise<boolean> {
  const top = mkdtempSync(join(tmpdir(), "watch-leftout-")), dir = join(top, "app"), other = join(top, "other");
  const write = (at: string, files: Files) => { for (const [f, body] of Object.entries(files)) { mkdirSync(dirname(join(at, f)), { recursive: true }); writeFileSync(join(at, f), body); } execFileSync("git", ["-C", at, "init", "-q"]); execFileSync("git", ["-C", at, "add", "-f", "."]); };
  try {
    write(dir, c.before);
    const was = await look([dir], c.id, "2027-03-01"), d: Record<string, Decision> = {};
    if (!was.length) throw new Error(`${c.name}: there is nothing to hide`);
    if (c.how === by) for (const f of was) d[f.id] = { action: "ignore", fingerprint: fingerprint(f), at: "2027-01-01", ...(f.places ? { places: f.places } : {}) };
    if (c.after) write(dir, c.after);
    if (c.other) write(other, c.other);
    const now = await look([dir, ...(c.other ? [other] : [])], c.id, c.date ?? "2027-03-01");
    if (!now.length) throw new Error(`${c.name}: the finding is gone, so nothing was tried (${basename(dir)})`);
    return now.some((f) => !f.left && !isHidden(f, d));
  } finally { rmSync(top, { recursive: true, force: true }); }
}
export const measure = () => Promise.all(cases.map(async (c) => ({ ...c, right: (await shown(c)) === c.back })));

if (process.argv[1]?.endsWith("leftout.mts")) {
  const all = await measure(), part = (how: string, back: boolean) => { const of = all.filter((r) => r.how === how && r.back === back); return `${of.filter((r) => r.right).length} of ${of.length}`; };
  console.table([by, list].map((how) => ({ how, "new problems shown": part(how, true), "stays hidden when nothing changed": part(how, false) })));
  for (const r of all) if (!r.right) console.log(`${r.back ? "Hides a new problem" : "Comes back for nothing"}: ${r.how}, ${r.name}`);
  process.exitCode = all.every((r) => r.right) ? 0 : 1;
}
