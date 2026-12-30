import "./home.js";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { checkComputer, keysInFile, keysInSettings } from "../src/computer.js";
import { news } from "../src/daily.js";
import { route } from "../src/fix.js";
import { KINDS } from "../src/keykinds.js";
import { digest } from "../src/report.js";
import { fingerprint, isHidden, saveDaily, saveScan, stateDir } from "../src/state.js";
import { MADE, mix } from "./made-keys.js";

const temp = () => mkdtempSync(join(tmpdir(), "mw-computer-"));
/** Every test gets a new, empty home, so nothing here reads or changes the real one. */
function fresh(): { home: string; claude: string } {
  const home = temp(), claude = join(home, ".claude");
  Object.assign(process.env, { HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: claude, MAXME_WATCH_DIR: join(home, ".maxme-watch") });
  delete process.env.HISTFILE; delete process.env.XDG_DATA_HOME;
  return { home, claude };
}
const put = (f: string, body: string) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, body); return f; };
const same = (v: string) => v, key = (n: string) => MADE[n][0];

test("chats: every kind of key is found, also after \\n, a colour code or a quote", async () => {
  const dir = temp();
  for (const k of KINDS) for (const [i, value] of MADE[k.name].entries()) for (const text of [`a\n${value}\nb`, `\u001b[32m${value}\u001b[0m`, `{"x":"${value}"}`, JSON.stringify({ x: `\n${value}` })]) {
    const found = await keysInFile(put(join(dir, "a.jsonl"), `{}\n${JSON.stringify({ content: text })}\n`), same);
    assert.deepEqual(found.map((h) => [h.name, h.line]), k.test || k.open ? [] : [[k.name, 2]], `${k.name} ${i}: ${text.slice(0, 30)}`);
  }
  // The same at the very end of a file, and without any other text.
  for (const k of KINDS) if (!k.test && !k.open) assert.equal((await keysInFile(put(join(dir, "e"), key(k.name)), same)).length, 1, k.name);
  const pem = `-----BEGIN PRIVATE KEY-----\n${mix(60)}\n${mix(60)}\n-----END PRIVATE KEY-----`;
  assert.deepEqual((await keysInFile(put(join(dir, "b"), JSON.stringify(pem)), same)).map((h) => h.name), ["Private key"]);
});

test("chats: a large file is read in parts, and each key is counted once with its line", async () => {
  const dir = temp(), PART = 4 << 20, k = key("Groq key"), long = key("1Password service token");
  for (const at of [PART - 30, PART - 4000, PART - 4120, PART + 5, 2 * PART - 60]) {
    const lines = "word word\n".repeat(Math.floor(at / 10)), body = `${lines}${" ".repeat(at - lines.length)}${k} ${long}\n${"tail tail\n".repeat(900)}${k}\n`;
    const found = await keysInFile(put(join(dir, "a"), body), same), line = lines.length / 10 + 1;
    assert.deepEqual(found.map((h) => [h.name, h.line]).sort(), [["1Password service token", line], ["Groq key", line]], String(at));
  }
});

test("the check names kind and place, never a key, in history, chats and settings", async () => {
  const { home, claude } = fresh();
  put(join(home, ".zsh_history"), `: 1:0;ls\n: 2:0;curl -H "Authorization: Bearer ${key("Resend key")}" https://api.acme.test\n`);
  put(join(claude, "projects/-a/s1.jsonl"), `{"t":"${key("Groq key")}"}\n`);
  put(join(claude, "projects/-a/s1/subagents/x.jsonl"), `{"t":"${key("Groq key")}","u":"${key("Anthropic key")}"}\n`);
  put(join(claude, "projects/-a/s1/tool-results/y.txt"), `sk-ant-your-key-goes-here-please-xxx ${key("Google API key")}`);
  put(join(claude, ".credentials.json"), JSON.stringify({ accessToken: key("Anthropic key") }));
  put(join(home, ".cursor/mcp.json"), `{ // mine\n "mcpServers": { "a": { "env": { "ACME_API_KEY": "${mix(32)}", "B_TOKEN": "\${B_TOKEN}", "MODE": "production" }, "args": ["--key", "${key("Linear key")}"] }, "b": { "headers": { "Authorization": "Bearer ${mix(30)}" } } } }`);
  put(join(home, ".codex/config.toml"), `# token = "${mix(30)}"\n[mcp_servers.a.env]\nACME_TOKEN = "${mix(31)}"\n`);
  const found = await checkComputer(home), all = JSON.stringify(found) + readdirSync(stateDir()).map((f) => readFileSync(join(stateDir(), f), "utf8")).join();
  assert.deepEqual(found.map((f) => [f.id, f.outcome, f.marks?.length]), [["left:history", "security", 1], ["left:chats", "security", 2], ["left:settings", "notice", 4]]);
  assert.match(found[0].entries![0], /^Resend key, last in ~\/\.zsh_history:2, \d{4}-/);
  assert.deepEqual(found[1].entries!.map((e) => e.split(",")[0]), ["Anthropic key", "Groq key"]);
  assert.deepEqual(found[2].entries, ["Linear key, as args, in ~/.cursor/mcp.json", "Possible key or password, as ACME_API_KEY, in ~/.cursor/mcp.json", "Possible key or password, as ACME_TOKEN, in ~/.codex/config.toml", "Possible key or password, as Authorization, in ~/.cursor/mcp.json"]);
  for (const v of [mix(12), ...["Resend key", "Groq key", "Anthropic key", "Linear key"].map((n) => key(n).slice(4, 20))]) assert.ok(!all.includes(v), "no part of a key is kept");
  assert.match(digest({ at: new Date().toISOString(), findings: found, notes: [], firstRun: false, ignored: 0 }), /Claude Code's saved chats/);
  assert.equal(route(found[1]).kind, "no");
  process.env.CLAUDE_CONFIG_DIR = join(home, "elsewhere");
  assert.equal((await checkComputer(home)).find((f) => f.id === "left:chats")?.marks?.length, 2, "the usual folder counts too");
  put(join(home, ".cursor/mcp.json"), "{ broken");
  assert.ok((await checkComputer(home)).some((f) => f.id === "unknown:left:settings"));
});

test("hidden keys stay hidden when old chats go, and a new key is news", async () => {
  const { home, claude } = fresh(), chat = put(join(claude, "projects/-a/1.jsonl"), `${key("Groq key")}\n`), other = put(join(claude, "projects/-a/2.jsonl"), `${key("Anthropic key")}\n`);
  const chats = async () => (await checkComputer(home)).find((f) => f.id === "left:chats")!, first = await chats();
  const hide = { [first.id]: { action: "ignore" as const, fingerprint: fingerprint(first), at: "" } };
  saveScan({ at: "2026-01-01", notes: [], firstRun: false, ignored: 0, findings: [first] });
  assert.ok(isHidden(first, hide));
  writeFileSync(other, "nothing\n");
  const less = await chats();
  assert.equal(less.marks!.length, 1); assert.ok(isHidden(less, hide));
  saveDaily({ at: "2026-01-02", findings: [less], told: [] }); assert.deepEqual(news(), []);
  appendFileSync(chat, `${key("Groq key").replace("q7Z", "q8Z")}\n`);
  const more = await chats();
  assert.equal(more.marks!.length, 2); assert.ok(!isHidden(more, hide));
  assert.match(more.entries![0], /^Groq key \(2 different ones\)/);
  saveDaily({ at: "2026-01-02", findings: [more], told: [] }); assert.equal(news().length, 1);
});

test("unchanged files are not read again, and what there is no time for is said", async () => {
  const { home, claude } = fresh(), f = put(join(claude, "projects/-a/1.jsonl"), `${key("Groq key")}\n`), when = new Date("2026-01-01");
  utimesSync(f, when, when);
  await checkComputer(home);
  writeFileSync(f, readFileSync(f, "utf8").replace("gsk_", "xxx_")); utimesSync(f, when, when);
  assert.ok((await checkComputer(home)).some((x) => x.id === "left:chats"), "same size and time: the earlier answer counts");
  put(join(claude, "projects/-a/2.jsonl"), "new\n");
  assert.match((await checkComputer(home, -1)).find((x) => x.id === "unknown:left:chats")!.change, /1 of 2 files left for the next check/);
  assert.deepEqual(await checkComputer(fresh().home), []);
});

test("settings: ordinary values are left alone", () => {
  assert.deepEqual(keysInSettings({ env: { PATH: "/usr/bin:/bin", MAX_TOKENS: "64000", API_KEY: "${KEY}", ANTHROPIC_MODEL: "claude-opus-5-6" }, permissions: { allow: ["Bash(git push:*)"] }, tokenStats: "a8f3b2c1d4e5f6a7b8c9", hooks: { Stop: [{ hooks: [{ command: "node /x/y1.mjs" }] }] } }), []);
});
