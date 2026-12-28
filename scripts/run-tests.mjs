// Runs the tests with an empty home, so they can't read or change the real user's settings.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const home = mkdtempSync(join(tmpdir(), "watch-tests-"));
const files = readdirSync("test").filter((f) => f.endsWith(".test.ts")).sort().map((f) => join("test", f));
const tsx = resolve("node_modules/tsx/dist/cli.mjs");
const r = spawnSync(process.execPath, [tsx, "--test", ...files], { stdio: "inherit", env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, ".claude"), MAXME_WATCH_DIR: join(home, ".maxme-watch") } });
rmSync(home, { recursive: true, force: true });
process.exit(r.status ?? 1);
