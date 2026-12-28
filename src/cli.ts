import { existsSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { approve, hide, refusal } from "./approve.js";
import { digest } from "./report.js";
import { scan } from "./scan.js";
import { sessionStart } from "./session.js";
import { loadConfig, loadScan, saveConfig, stateDir } from "./state.js";
import { tilde } from "./util.js";

const HELP = `MAXME Watch: what changed under your Claude setup and projects.

  check                    look everything up and list what needs you
  list                     show the last check again
  add <folder>...          watch a project
  remove <folder>...       stop watching a project
  repos                    list watched projects
  private <name>...        never send these package names anywhere (@scope/* works)
  exclude <folder>...      stay quiet at session start in this folder

Only you, in your own terminal:
  approve <number>...      install a reviewed plugin update, or accept a change
  ignore <number>...       hide a finding until something about it changes
  snooze <number> [days]   hide it for a while (14 days)

Its own files are in ${tilde(stateDir())}.
`;

async function main([cmd, ...args]: string[]): Promise<number> {
  const cfg = loadConfig(), json = args.includes("--json"), folder = (p: string) => { const full = resolve(p.replace(/^~(?=\/|$)/, homedir())); return existsSync(full) ? realpathSync(full) : full; };
  switch (cmd) {
    case "check": { const s = await scan(); process.stdout.write(json ? JSON.stringify(s, null, 2) + "\n" : digest(s)); return 0; }
    case "list": { const s = loadScan(); if (!s) { console.error("Nothing has been checked yet. Run a check first."); return 1; } process.stdout.write(json ? JSON.stringify(s, null, 2) + "\n" : digest(s)); return 0; }
    case "add": case "exclude": {
      if (!args.length) { console.error(`Which folder? ${cmd} <folder>`); return 2; }
      for (const a of args) { const f = folder(a); if (!existsSync(f) || !statSync(f).isDirectory()) { console.error(`Not a folder: ${a}`); return 2; } const list = cmd === "add" ? cfg.repos : cfg.exclude; if (!list.includes(f)) list.push(f); console.log(`${cmd === "add" ? "Watching" : "Quiet in"} ${tilde(f)}`); }
      saveConfig(cfg); return 0;
    }
    case "remove": {
      const no = refusal(); if (no) { console.error(no); return 2; }
      for (const a of args) { const f = folder(a); if (!cfg.repos.includes(f)) { console.error(`Not being watched: ${a}`); return 2; } cfg.repos = cfg.repos.filter((x) => x !== f); console.log(`Stopped watching ${tilde(f)}`); }
      saveConfig(cfg); return 0;
    }
    case "repos": console.log(cfg.repos.length ? cfg.repos.map(tilde).join("\n") : "No projects are being watched. Add one with: add <folder>"); return 0;
    case "private": cfg.private = [...new Set([...cfg.private, ...args])]; saveConfig(cfg); console.log(`Private: ${cfg.private.join(", ") || "none"}`); return 0;
    case "approve": return approve(args);
    case "ignore": case "snooze": return hide(cmd, args);
    case "session-start": sessionStart(); return 0;
    default: process.stdout.write(HELP); return cmd && !["help", "--help", "-h"].includes(cmd) ? 2 : 0;
  }
}

main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { console.error(`Watch stopped: ${(e as Error).message}`); process.exitCode = 1; });
