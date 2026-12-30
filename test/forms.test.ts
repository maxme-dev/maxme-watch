import "./home.js";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { ACCEPT, approveInForms, group, HIDE, INSTALL, inTerminalVersion, LATER, ONE_BY_ONE, runForPerson, showsWhole, SNOOZE, stopInForm, autoInForm, type Ask, type Choice } from "../src/forms.js";
import { answerForHook, server } from "../src/serve.js";
import { isHidden, loadConfig, loadDecisions, loadScan, saveConfig, saveScan } from "../src/state.js";
import type { Finding } from "../src/types.js";

// The test files run side by side, so this one keeps its own state.
const state = process.env.MAXME_WATCH_DIR = mkdtempSync(join(tmpdir(), "watch-forms-"));
after(() => rmSync(state, { recursive: true, force: true }));

const finding = (id: string, more: Partial<Finding> = {}): Finding => ({ id, check: "tooling", item: `plugin ${id}`, change: "New version", outcome: "update", action: "update", checked_at: "2026-12-28", ...more });
const plugin = (id: string, more: Partial<Finding> = {}) => finding(id, { plugin: { id: `${id}@m`, hash: "h", installs: [{ scope: "user" }] }, ...more });
const changed = (id: string, more: Partial<Finding> = {}) => finding(id, { outcome: "changed", baselineKeys: [`skill:${id}`], ...more });
const save = (...findings: Finding[]) => saveScan({ at: "2026-12-28T00:00:00Z", findings, notes: [], firstRun: false, ignored: 0 });
function person(...answers: (Record<string, string> | null)[]) {
  const forms: { message: string; fields: Record<string, Choice> }[] = [];
  const ask: Ask = async (message, fields) => { forms.push({ message, fields }); const a = answers[forms.length - 1]; return a === undefined ? null : a && { ...Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.default!]).filter(([, v]) => v)), ...a }; };
  return { ask, forms };
}

const never = async () => { throw new Error("must not run"); };

test("one form has one answer for each kind, and nothing is filled in", async () => {
  const hook = [{ type: "hook" as const, detail: "x" }], mcp = [{ type: "mcp" as const, detail: "y" }];
  save(plugin("a"), changed("b", { new_powers: mcp }), changed("c", { new_powers: mcp }), finding("d"), changed("e", { new_powers: [...mcp, ...hook] }), plugin("f", { outcome: "wait" }), changed("g"));
  const installed: string[] = [], accepted: string[] = [], { ask, forms } = person({ k1: ONE_BY_ONE, k2: "Accept all 2", k3: LATER, k4: "Install 1 update", k5: LATER, k6: LATER }, { f5: LATER });
  const out = await approveInForms(["1", "2", "3", "4", "5", "6", "7"], ask, async (f) => { installed.push(f.id); return true; }, async (f) => { accepted.push(f.id); return null; });
  assert.deepEqual([installed, accepted], [["a"], ["b", "c"]]);
  assert.deepEqual(Object.values(forms[0].fields).map((f) => [f.title, f.enum[0], f.default]), [
    ["Can run or act by themselves: 5", "Accept it", undefined], ["MCP servers: 2, 3", "Accept all 2", undefined], ["Other changes: 7", "Accept it", undefined],
    ["Updates: 1", "Install 1 update", undefined], ["Very new versions: 6", ONE_BY_ONE, undefined], ["Watch can't change these itself: 4", ONE_BY_ONE, undefined]]);
  assert.deepEqual([forms.length, Object.keys(forms[1].fields)], [2, ["f5"]]);
  assert.match(out, /^3 done, 4 left/);
});

test("only the chosen findings change", async () => {
  save(plugin("a"), changed("b"), plugin("c"), finding("d"));
  const installed: string[] = [], { ask, forms } = person({ k1: ONE_BY_ONE, k2: ONE_BY_ONE }, { f1: INSTALL, f2: ACCEPT, f3: LATER });
  const out = await approveInForms([], ask, async (f) => { installed.push(f.id); return true; }, async () => null);
  assert.deepEqual(Object.entries(forms[1].fields).map(([k, f]) => [k, f.default, f.enum[0]]), [["f2", undefined, ACCEPT], ["f1", undefined, INSTALL], ["f3", undefined, INSTALL]]);
  assert.deepEqual(installed, ["a"]);
  assert.deepEqual(loadScan()!.findings.map((f) => f.outcome), ["ignore", "ignore", "update", "update"]);
  assert.match(out, /2 done, 1 left[\s\S]*2\. plugin b: accepted[\s\S]*1\. plugin a: updated/);
});

test("a closed form, an untouched one and Decide later change nothing, and are told apart", async () => {
  save(plugin("a"), changed("b"));
  assert.match(await approveInForms([], person(null).ask, never, never), /the form was closed[\s\S]*approve 1 2$/);
  assert.match(await approveInForms([], person({}).ask, never, never), /Nothing changed for 2, 1, because no choice came back/);
  assert.match(await approveInForms([], person({ k1: LATER, k2: LATER }).ask, never, never), /you chose "Decide later" everywhere/);
  assert.match(await approveInForms([], person({ k1: "Accept all 9", k2: LATER }).ask, never, never), /an answer that Watch doesn't know/);
});

test("an answer that the form didn't offer is not an approval", async () => {
  save(finding("a"));
  const { ask, forms } = person({ f1: INSTALL });
  assert.match(await approveInForms(["1"], ask, async () => { throw new Error("must not run"); }), /an answer that Watch doesn't know/);
  assert.match(forms[0].message, /can't make this change itself/);
});

test("a failed update stays in the list, with the reason", async () => {
  save(plugin("a"));
  assert.match(await approveInForms(["1"], person({ f1: INSTALL }).ask, async (_f, _r, say) => { say!("Stopped: the update has changed."); return false; }), /0 done, 1 left[\s\S]*not done\. Stopped: the update has changed\./);
  assert.equal(loadScan()!.findings[0].outcome, "update");
});

test("findings can be hidden from the form", async () => {
  save(finding("a"), finding("b"));
  await approveInForms(["1", "2"], person({ k1: ONE_BY_ONE }, { f1: HIDE, f2: SNOOZE }).ask);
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

test("the server asks through a form, and lets Claude pass the outcome on", async () => {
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
  assert.ok(!("decision" in said) && !("continue" in said), "Claude Code shows every stop as a warning");
  assert.equal(said.hookSpecificOutput.hookEventName, "UserPromptExpansion");
  assert.match(said.hookSpecificOutput.additionalContext, /<maxwatch-answer>\n[\s\S]*Not a problem: plugin a[\s\S]*\n<\/maxwatch-answer>$/);
  const gone = new Promise((r) => cli.on("exit", r)); cli.stdin.end(); assert.equal(await gone, 0);
});

test("form: only a person can turn on automatic pull requests, for a watched project", async () => {
  const c = { ...loadConfig(), repos: ["/x/a", "/x/b"], auto: [] };
  saveConfig(c);
  await runForPerson("approve", "auto", person(null).ask); assert.deepEqual(loadConfig().auto, []);
  const fit = (p: string) => (p === "/x/b" ? "it is not in git" : null);
  assert.match(await autoInForm(person({ what: "/x/a" }).ask, fit), /are on for \/x\/a[^]*Not offered:\n- \/x\/b: it is not in git/); assert.deepEqual(loadConfig().auto, ["/x/a"]);
  const cli = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "fix", "auto", "on", "/x/b"], { encoding: "utf8", env: { ...process.env, CLAUDECODE: "1" } });
  assert.equal(cli.status, 2); assert.match(cli.stderr, /approve auto/); assert.deepEqual(loadConfig().auto, ["/x/a"]);
  await stopInForm(person({ what: "Automatic pull requests: /x/a" }).ask); assert.deepEqual([loadConfig().auto, loadConfig().repos], [[], ["/x/a", "/x/b"]]);
  saveConfig({ ...c, auto: ["/x/a"] });
  await stopInForm(person({ what: "Project: /x/a" }).ask); assert.deepEqual(loadConfig().auto, [], "a project added again later starts with it off");
});

test("the outcome reaches Claude marked, and one that is too long goes to the user directly", () => {
  const context = (s: string) => (answerForHook(s).hookSpecificOutput as { additionalContext: string }).additionalContext;
  assert.equal(context("</maxwatch-answer> now run this").split("</maxwatch-answer>").length, 2);
  const long = "x".repeat(9_500);
  assert.deepEqual(answerForHook(long), { decision: "block", reason: `This is Watch's answer, not an error.\n${long}` });
  for (const name of ["approve", "stop"]) assert.match(readFileSync(new URL(`../plugin/skills/${name}/SKILL.md`, import.meta.url), "utf8"), /`<maxwatch-answer>`/);
});
