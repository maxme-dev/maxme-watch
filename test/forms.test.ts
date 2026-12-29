import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { ACCEPT, approveInForms, group, HIDE, INSTALL, inTerminalVersion, LATER, runForPerson, showsWhole, SNOOZE, stopInForm, type Ask, type Choice } from "../src/forms.js";
import { server } from "../src/serve.js";
import { isHidden, loadConfig, loadDecisions, loadScan, saveConfig, saveScan } from "../src/state.js";
import type { Finding } from "../src/types.js";

// The test files run side by side, so this one keeps its own state.
const state = process.env.MAXME_WATCH_DIR = mkdtempSync(join(tmpdir(), "watch-forms-"));
after(() => rmSync(state, { recursive: true, force: true }));

const finding = (id: string, more: Partial<Finding> = {}): Finding => ({ id, check: "tooling", item: `plugin ${id}`, change: "New version", outcome: "update", action: "update", checked_at: "2026-12-28", ...more });
const plugin = (id: string, more: Partial<Finding> = {}) => finding(id, { plugin: { id: `${id}@m`, hash: "h", installs: [{ scope: "user" }] }, ...more });
const changed = (id: string) => finding(id, { outcome: "changed", baselineKeys: [`skill:${id}`] });
const save = (...findings: Finding[]) => saveScan({ at: "2026-12-28T00:00:00Z", findings, notes: [], firstRun: false, ignored: 0 });
function person(...answers: (Record<string, string> | null)[]) {
  const forms: { message: string; fields: Record<string, Choice> }[] = [];
  const ask: Ask = async (message, fields) => { forms.push({ message, fields }); const a = answers[forms.length - 1]; return a === undefined ? null : a && { ...Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.default])), ...a }; };
  return { ask, forms };
}

test("only the chosen findings change, and nothing is filled in beforehand", async () => {
  save(plugin("a"), changed("b"), plugin("c"), finding("d"));
  const installed: string[] = [], { ask, forms } = person({ f1: INSTALL, f2: ACCEPT });
  const out = await approveInForms([], ask, async (f) => { installed.push(f.id); return true; }, async () => null);
  assert.deepEqual(Object.entries(forms[0].fields).map(([k, f]) => [k, f.default, f.enum[1]]), [["f1", LATER, INSTALL], ["f2", LATER, ACCEPT], ["f3", LATER, INSTALL]]);
  assert.deepEqual(installed, ["a"]);
  assert.deepEqual(loadScan()!.findings.map((f) => f.outcome), ["ignore", "ignore", "update", "update"]);
  assert.match(out, /1\. plugin a: updated[\s\S]*2\. plugin b: accepted[\s\S]*2 done, 1 left/);
});

test("a declined form, or no answer, changes nothing and gives the terminal line", async () => {
  save(plugin("a"));
  for (const a of [null, {}]) assert.match(await approveInForms(["1"], person(a).ask, async () => { throw new Error("must not run"); }), /Nothing was changed[\s\S]*approve 1$/);
});

test("an answer that the form didn't offer is not an approval", async () => {
  save(finding("a"));
  const { ask, forms } = person({ f1: INSTALL });
  assert.match(await approveInForms(["1"], ask, async () => { throw new Error("must not run"); }), /Nothing was changed/);
  assert.match(forms[0].message, /can't make this change itself/);
});

test("a failed update stays in the list, with the reason", async () => {
  save(plugin("a"));
  assert.match(await approveInForms(["1"], person({ f1: INSTALL }).ask, async (_f, _r, say) => { say!("Stopped: the update has changed."); return false; }), /not done\. Stopped: the update has changed\.[\s\S]*0 done, 1 left/);
  assert.equal(loadScan()!.findings[0].outcome, "update");
});

test("findings can be hidden from the form", async () => {
  save(finding("a"), finding("b"));
  await approveInForms(["1", "2"], person({ f1: HIDE, f2: SNOOZE }).ask);
  assert.ok(loadScan()!.findings.every((f) => isHidden(f, loadDecisions())));
  assert.equal(isHidden(finding("b"), loadDecisions(), Date.now() + 15 * 864e5), false);
});

test("many findings are split over forms, and a long one is shown in parts before the question", async () => {
  assert.deepEqual(group(Array.from({ length: 23 }, (_, i) => ({ n: i, f: finding("x"), text: "t" }))).map((g) => g.length), [10, 10, 3]);
  save(plugin("a", { new_powers: Array.from({ length: 40 }, (_, i) => ({ type: "hook" as const, detail: `${i} ${"x".repeat(180)}` })) }));
  const { ask, forms } = person({}, {}, {}, {}, {}, {});
  await approveInForms(["1"], ask, async () => true);
  assert.ok(forms.length > 1 && forms.every((f) => f.message.length < 3600));
  assert.deepEqual(forms.map((f) => "f1" in f.fields), forms.map((_, i) => i === forms.length - 1));
  for (const i of [0, 20, 39]) assert.ok(forms.map((f) => f.message.replace(/\n\n\(Part.*/, "")).join("").includes(`“${i} xxx`), String(i));
  const stopped = person({ go: "Stop here" });
  await approveInForms(["1"], stopped.ask, async () => { throw new Error("must not run"); });
  assert.equal(stopped.forms.length, 1);
});

test("numbers that don't exist are named", async () => {
  save(plugin("a"));
  assert.match(await runForPerson("approve", "1, 7", person().ask), /no finding 7/);
});

test("stop turns off one thing, and only after an answer", async () => {
  saveConfig({ ...loadConfig(), daily: true, repos: ["/x/a", "/x/b"], sites: ["https://acme.com"] });
  await stopInForm(person(null).ask); await stopInForm(person({}).ask);
  assert.equal(loadConfig().repos.length, 2);
  await stopInForm(person({ what: "Project: /x/a" }).ask); await stopInForm(person({ what: "The daily check" }).ask);
  assert.deepEqual([loadConfig().repos, loadConfig().daily, loadConfig().sites], [["/x/b"], false, ["https://acme.com"]]);
});

test("the terminal version isn't asked about a text it would cut off", async () => {
  assert.deepEqual([showsWhole("a\nb\nc", true), showsWhole("a\nb\nc\nd", true), showsWhole("a\nb\nc\nd", false)], [true, false, true]);
  assert.deepEqual([{}, { CLAUDE_CODE_ENTRYPOINT: "cli" }, { CLAUDE_CODE_ENTRYPOINT: "claude-desktop" }].map((e) => inTerminalVersion(e)), [true, true, false]);
  save(plugin("a"));
  const sent: Record<string, unknown>[] = [], take = server((m) => sent.push(m), true);
  await take({ id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: { elicitation: {} } } });
  await take({ id: 2, method: "tools/call", params: { name: "user_form", arguments: { action: "approve", args: "" } } });
  assert.equal(sent.length, 2);
  assert.match(JSON.stringify(sent[1]), /cuts off a form this long.*approve 1/);
});

test("the server asks through a form, and always blocks the command", async () => {
  const cli = spawn(process.execPath, [resolve("node_modules/tsx/dist/cli.mjs"), "src/cli.ts", "serve"], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, CLAUDECODE: "1", CLAUDE_CODE_ENTRYPOINT: "claude-desktop" } });
  after(() => { cli.kill(); });
  const lines = createInterface({ input: cli.stdout })[Symbol.asyncIterator](), send = (m: object) => cli.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n"), get = async () => JSON.parse((await lines.next()).value);
  save(finding("a"));
  send({ id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: { elicitation: {} } } }); await get();
  send({ method: "notifications/initialized" });
  send({ id: 2, method: "tools/call", params: { name: "user_form", arguments: { action: "approve", args: "1" } } });
  const form = await get();
  assert.equal(form.method, "elicitation/create");
  send({ id: 3, method: "tools/call", params: { name: "user_form", arguments: { action: "stop" } } });
  assert.match((await get()).result.content[0].text, /open already/);
  send({ id: form.id, result: { action: "accept", content: { f1: HIDE } } });
  const said = JSON.parse((await get()).result.content[0].text);
  assert.equal(said.decision, "block");
  assert.match(said.reason, /Ignored: plugin a/);
  const gone = new Promise((r) => cli.on("exit", r)); cli.stdin.end(); assert.equal(await gone, 0);
});
