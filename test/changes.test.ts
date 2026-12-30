import "./home.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { addLine, commitOf, pinLine } from "../src/changes.js";
import { add, results, settle, type History, type Pull } from "../src/history.js";
import { VERSION } from "../src/mcp.js";
import type { Finding } from "../src/types.js";
// evals/fixes.mts tries the same with real package managers. These are the parts that need no tool.

const A = "a".repeat(40), B = "b".repeat(40), T = "c".repeat(40);

test("a version stands for the commit, not for the tag's own object, and gets its most exact name", () => {
  const refs = [`${T}\trefs/tags/v4`, `${A}\trefs/tags/v4^{}`, `${A}\trefs/tags/v4.2.9`, `${A}\trefs/tags/v4.2.10`, `${B}\trefs/tags/v4.1.0`, `${A}\trefs/tags/4.9.9`, `${B}\trefs/heads/main`, `${A}\trefs/heads/same`, `${A}\trefs/tags/same`, `${A}\trefs/heads/two`, `${B}\trefs/tags/two`, "not a line"].join("\n");
  assert.deepEqual(commitOf(refs, "v4"), { sha: A, label: "v4.2.10" });
  assert.deepEqual(commitOf(refs, "v4.1.0"), { sha: B, label: "v4.1.0" });
  assert.equal((commitOf(refs, "same") as { sha: string }).sha, A);
  for (const [ref, why] of [["main", /follows a branch/], ["two", /differ/], ["v5", /no version/], ["v4^{}", /no version/]] as const) assert.match(commitOf(refs, ref) as string, why);
});

test("only the version in the line changes", () => {
  const to = { sha: A, label: "v4.2.1" }, u = { name: "a/b", ref: "v4", note: "" };
  assert.equal(pinLine("  - uses: 'a/b@v4'\r", u, to), `  - uses: 'a/b@${A}' # v4.2.1\r`);
  assert.equal(pinLine("  - uses: a/b@v4 # v4.1 why", { ...u, note: "v4.1 why" }, to), `  - uses: a/b@${A} # v4.2.1 why`);
  assert.equal(pinLine("  - uses: other/b@v4", u, to), "  - uses: other/b@v4");
});

test("a setting goes in its own table, and nothing else moves", () => {
  assert.equal(addLine("", "x = 1", "t"), "[t]\nx = 1\n");
  assert.equal(addLine("a=1", "x=1"), "a=1\nx=1\n");
  assert.equal(addLine("[tool.uv] # mine\nb = 2\n[z]\n", "x = 1", "tool.uv"), "[tool.uv] # mine\nx = 1\nb = 2\n[z]\n");
  assert.equal(addLine("[tool.uv.sources]\nb = 2\n", "x = 1", "tool.uv"), "[tool.uv.sources]\nb = 2\n\n[tool.uv]\nx = 1\n");
  assert.equal(addLine("[t]\r\nb = 2\r\n", "x = 1", "t"), "[t]\r\nx = 1\r\nb = 2\r\n");
});

const loose: Finding = { id: "workflow:/p/app:unpinned", check: "code", item: "GitHub Actions in app", change: "x", outcome: "notice", action: "review", checked_at: "2026-12-30", rating: { score: 30, why: ["an outside action can change without you"] } };
const seen = (at: string, findings: Finding[]) => ({ at, findings, hidden: new Set<string>(), cfg: { repos: ["/p/app"], sites: [], clouds: [] }, repos: [{ name: "app", path: "/p/app", locked: [] }] });

test("the results judge a kind of fix only after enough pull requests, and a problem that comes back counts against it", () => {
  let h: History = { since: "2026-12-30", watch: VERSION, problems: {}, pulls: [] };
  h = add(h, seen("2026-12-30T10:00:00Z", [loose]));
  const key = Object.keys(h.problems)[0], pull = (n: number, state?: Pull["state"]): Pull => ({ url: `https://github.com/a/b/pull/${n}`, project: "app", keys: [key], by: "pin", opened: "2026-12-30T10:00:00Z", ...(state ? { state, ended: "2027-01-01T09:00:00Z" } : {}) });
  assert.match(results(h), /GitHub Actions without a fixed version: none yet/);
  h = add({ ...h, pulls: [pull(1, "MERGED")] }, seen("2026-12-31T10:00:00Z", []));
  assert.match(results(h), /1 opened, 1 merged, 0 closed without merging, 0 open\n  After merging: 1 of 1 problems confirmed gone, 0 came back\n  Half were merged within 2 days\n  Too early to judge: 1 of the 10/);
  const ten = Array.from({ length: 10 }, (_, i) => pull(i, i < 8 ? "MERGED" : "CLOSED"));
  assert.match(results({ ...h, pulls: ten }), /Meets the goal/);
  assert.match(results({ ...h, pulls: [...ten.slice(1), pull(11, "CLOSED")] }), /Misses the goal: 70% merged as Watch wrote them/);
  const back = add(h, seen("2027-01-02T10:00:00Z", [loose]));
  assert.equal(back.problems[key].back, 1);
  assert.match(results({ ...back, pulls: ten }), /Misses the goal: 80% merged as Watch wrote them, [1-9]\d* came back/);
});

test("a pull request that needed more commits is merged, but not as Watch wrote it", () => {
  const h: History = { since: "2026-12-30", watch: VERSION, problems: {}, pulls: [A, B].map((head, i) => ({ url: `https://github.com/a/b/pull/${i}`, project: "app", keys: [], by: "pin", head })) };
  const after = settle(h, (_, args) => ({ code: 0, out: args.includes("state") ? "MERGED\n" : `${A}\n`, missing: false, timedOut: false }));
  assert.deepEqual(after.pulls.map((p) => p.edited), [false, true]);
  assert.match(results(after), /2 merged \(1 after more commits\)/);
});
