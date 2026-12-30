// The first import of every test file. It gives the file an empty home of its own before anything else loads, so that no test can read or change your settings, however it is started.
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = realpathSync(mkdtempSync(join(tmpdir(), "watch-home-")));
Object.assign(process.env, { HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, ".claude"), MAXME_WATCH_DIR: join(home, ".maxme-watch") });
process.on("exit", () => rmSync(home, { recursive: true, force: true }));
