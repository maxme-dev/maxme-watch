import "./home.js";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { cases, shown } from "../evals/leftout.mjs";
import { hideFinding } from "../src/approve.js";
import { byList, leftOf, sayLeft } from "../src/leftout.js";
import { digest } from "../src/report.js";
import { readRepo } from "../src/repos.js";
import { checkRisky } from "../src/risky.js";
import { loadDecisions } from "../src/state.js";
import type { Finding } from "../src/types.js";

for (const c of cases) test(`${c.how}: ${c.name}`, async () => assert.equal(await shown(c), c.back));

test("what is left out is in the report, with who said so and why", () => {
  const dir = mkdtempSync(join(tmpdir(), "watch-list-")); writeFileSync(join(dir, "a.tsx"), "export const A = () => <p dangerouslySetInnerHTML={{ __html: article }} />;\n");
  const put = (body: string) => { writeFileSync(join(dir, ".maxwatch.json"), body); const r = readRepo(dir); return byList(checkRisky([r]), [r]); };
  const good = put(JSON.stringify({ not_a_problem: [{ what: "html:note", file: "a.tsx", why: "Our [own](https://x.test) text" }] })), f = good.findings[0];
  assert.deepEqual(good.notes, []); assert.ok(f.left);
  const text = digest({ at: "2027-01-01", findings: [], notes: [], firstRun: false, ignored: 0, left: [leftOf(f)] });
  assert.match(text, /## Left out, because a person said it is no problem\n[^]*a\.tsx\): the project's list says why: /); assert.doesNotMatch(text, /\]\(https/, "words from a project can't make a link");
  assert.match(sayLeft(leftOf({ ...f, left: undefined })), /you said that it isn't a problem$/);
  for (const [body, says] of [["{", /could not be read/], ["{}", /no list called not_a_problem/], [JSON.stringify({ not_a_problem: [{ what: "html:note", file: "a.tsx" }] }), /entry 1 in .*needs/], [JSON.stringify({ not_a_problem: [{ what: "html:note", file: "a.tsx", why: "x", places: -1 }] }), /entry 1/]] as const) { const r = put(body); assert.ok(!r.findings[0].left); assert.match(r.notes[0], says); }
});

test("a finding from an older report, without its places, can't be hidden", () => {
  const f = { id: "html:/p:note", check: "code", item: "text", change: "", outcome: "notice", action: "review", checked_at: "2027-01-01", matches: [{ repo: "p", file: "a.tsx", line: 1, kind: "live" }] } as Finding;
  assert.match(hideFinding(f, 0), /^Not hidden: .*Run a check first/); assert.deepEqual(loadDecisions(), {});
  assert.match(hideFinding({ ...f, places: ["abc"] }, 0), /^Not a problem: /); assert.deepEqual(loadDecisions()[f.id].places, ["abc"]);
  assert.match(hideFinding({ ...f, places: ["abc"] }, 14), /still counts as open/);
});
