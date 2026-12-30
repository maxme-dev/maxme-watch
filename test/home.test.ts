import "./home.js";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const HERE = import.meta.dirname, ROOT = join(HERE, "..");

test("every test file makes its own home before anything else", () => {
  for (const f of readdirSync(HERE).filter((x) => x.endsWith(".test.ts"))) assert.ok(readFileSync(join(HERE, f), "utf8").startsWith('import "./home.js";\n'), f);
  assert.match(readFileSync(join(ROOT, "evals/checks.mts"), "utf8"), /^(?:\/\/.*\n)*import "\.\.\/test\/home\.js";\n/);
});

test("a test file that is run by itself leaves the user's data alone", () => {
  const home = mkdtempSync(join(tmpdir(), "watch-stand-in-")), data = join(home, ".maxme-watch"), files = ["baseline.json", "config.json", "daily.json", "history.json", "latest.json"];
  try {
    mkdirSync(data); for (const f of files) writeFileSync(join(data, f), `{"mine":"${f}"}`);
    // As in a terminal: only the home is set.
    const { MAXME_WATCH_DIR: _w, CLAUDE_CONFIG_DIR: _c, NODE_TEST_CONTEXT: _n, ...env } = process.env;
    const r = spawnSync(process.execPath, [join(ROOT, "node_modules/tsx/dist/cli.mjs"), "--test", join(HERE, "watch.test.ts")], { cwd: ROOT, env: { ...env, HOME: home, USERPROFILE: home }, encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout.slice(-1500)); assert.match(r.stdout, /daily check: once a day/);
    assert.deepEqual(readdirSync(data).sort(), files); for (const f of files) assert.equal(readFileSync(join(data, f), "utf8"), `{"mine":"${f}"}`);
  } finally { rmSync(home, { recursive: true, force: true }); }
});
