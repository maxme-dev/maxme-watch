import { spawnSync } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { readChangelog, vendorList } from "./api.js";
import { auto } from "./auto.js";
import { approve, hide, refusal } from "./approve.js";
import { CLIS, TOOL_SOURCE } from "./clis.js";
import { cloudName, CLOUDS, findCloud } from "./cloud.js";
import { suggest, suggestText } from "./first.js";
import { fix, run, Stop } from "./fix.js";
import { loadHistory, results, saveHistory, settle } from "./history.js";
import { details, logName, putTotals, sendLog, totals, unsafe } from "./log.js";
import { getText } from "./net.js";
import { savePage } from "./page.js";
import { digest } from "./report.js";
import { scan } from "./scan.js";
import { blockAgents, serve } from "./serve.js";
import { siteAddress } from "./sites.js";
import { sessionDaily, sessionStart } from "./session.js";
import { loadBaseline, loadConfig, loadScan, saveConfig, stateDir } from "./state.js";
import { tilde } from "./util.js";

const HELP = `MaxWatch: what changed under your Claude setup and projects.

  check                    look everything up and list what needs you
  list                     show the last check again
  report [--open]          write the last check as a page on this computer, with scores
  add <folder>...          watch a project
  repos                    list watched projects
  suggest                  list projects you recently used Claude Code in, to add
  private <name>...        never send these package names anywhere (@scope/* works)
  daily on                 run a full check by itself, in the first session of each day
  exclude <folder>...      stay quiet at session start in this folder
  vendors                  list the changelogs it can read
  vendor add <name> <address> [--package <name>] [--host <host>]
                           read another vendor's changelog (RSS, Atom or Markdown)
  site add <address>       check a website of yours: missing browser protections, code
                           from new places, and files that should not be public
  sites                    list watched websites
  cloud add supabase <project>, cloud add vercel <team>
                           read the security settings of a cloud account, with the
                           command-line tool you are signed in to. Changes nothing
  clouds                   list watched cloud accounts
  tool add <command> <npm:package | pypi:package | github:owner/repo>
                           check another command-line tool
  fix plan <number>        say what fixing a finding takes
  fix start <number> [--in <folder>] [--run "<check>"]
                           prepare the fix on its own branch, in a separate copy
  fix test [<name>]        run the project's checks again and compare
  fix pr [<name>] [--title "..."] [--note "..."]
                           open a pull request. Never merges
  fix auto                 where Watch may open pull requests by itself
  fix auto on <folder>, fix auto off <folder>
                           small package fixes only, after a check. Off to begin with
  fix auto run             do that now, for the last check
  log                      where the numbers of findings and fixes go
  log on <owner/name>, log off
                           keep them as a page in a private GitHub repository of yours,
                           brought up to date after each check. Off to begin with
  log now                  bring it up to date now
  log show                 what is open and fixed in each project. Only shown here
  totals [--into <file>]   what was found and fixed, as numbers only
  results                  how the pull requests did, for each kind of fix
  fix list, fix drop [<name>]
                           list the copies, or remove one

Only you, in your own terminal, or in a form with /maxwatch:approve and /maxwatch:stop:
  approve <number>...      install a reviewed plugin update, or accept a change
  ignore <number>...       hide a finding until something about it changes
  snooze <number> [days]   hide it for a while (14 days)
  daily off                stop the daily check
  remove <folder>...       stop watching a project
  site remove <address>    stop checking a website
  cloud remove <id>        stop checking a cloud account
  vendor remove <name>     stop reading a changelog you added
  tool remove <command>    stop checking a tool you added

Its own files are in ${tilde(stateDir())}.
`;

async function main([cmd, ...args]: string[]): Promise<number> {
  const cfg = loadConfig(), json = args.includes("--json"), folder = (p: string) => { const full = resolve(p.replace(/^~(?=\/|$)/, homedir())); return existsSync(full) ? realpathSync(full) : full; };
  switch (cmd) {
    case "check": { const s = await scan(), sent = sendLog(run); process.stdout.write(json ? JSON.stringify(s, null, 2) + "\n" : digest(s) + (sent ? `\n${sent}\n` : "")); return 0; }
    case "list": { const s = loadScan(); if (!s) { console.error("Nothing has been checked yet. Run a check first."); return 1; } process.stdout.write(json ? JSON.stringify(s, null, 2) + "\n" : digest(s)); return 0; }
    case "report": {
      const s = loadScan();
      if (!s) { console.error("Nothing has been checked yet. Run a check first."); return 1; }
      const to = savePage(s);
      console.log(to);
      if (args.includes("--open")) {
        const [tool, ...first] = process.platform === "darwin" ? ["open"] : process.platform === "win32" ? ["cmd", "/c", "start", ""] : ["xdg-open"], r = spawnSync(tool, [...first, to], { stdio: "ignore", timeout: 10000 });
        if (r.status !== 0) { console.error("Could not open it. Open that file in your browser."); return 1; }
      }
      return 0;
    }
    case "add": case "exclude": {
      if (!args.length) { console.error(`Which folder? ${cmd} <folder>`); return 2; }
      for (const a of args) { const f = folder(a); if (!existsSync(f) || !statSync(f).isDirectory()) { console.error(`Not a folder: ${a}`); return 2; } const list = cmd === "add" ? cfg.repos : cfg.exclude; if (!list.includes(f)) list.push(f); console.log(`${cmd === "add" ? "Watching" : "Quiet in"} ${tilde(f)}`); }
      saveConfig(cfg); return 0;
    }
    case "remove": {
      const no = refusal(); if (no) { console.error(no); return 2; }
      for (const a of args) { const f = folder(a); if (!cfg.repos.includes(f)) { console.error(`Not being watched: ${a}`); return 2; } cfg.repos = cfg.repos.filter((x) => x !== f); cfg.auto = cfg.auto?.filter((x) => x !== f); console.log(`Stopped watching ${tilde(f)}`); }
      saveConfig(cfg); return 0;
    }
    case "repos": console.log(cfg.repos.length ? cfg.repos.map(tilde).join("\n") : "No projects are being watched. Add one with: add <folder>"); return 0;
    case "suggest": console.log(suggestText(suggest(process.cwd()))); return 0;
    case "private": cfg.private = [...new Set([...cfg.private, ...args])]; saveConfig(cfg); console.log(`Private: ${cfg.private.join(", ") || "none"}`); return 0;
    case "vendors": for (const v of vendorList(cfg.vendors)) console.log(`${v.name}: ${v.feed}`); return 0;
    case "vendor": {
      const [what, name, feed, ...rest] = args;
      if (what === "add" && name && feed) {
        if (!/^https:\/\/[^\s]+$/.test(feed)) { console.error("The address has to start with https://"); return 2; }
        const packages: string[] = [], hosts: string[] = [];
        for (let i = 0; i < rest.length; i += 2) { if (!["--package", "--host"].includes(rest[i]) || !rest[i + 1]) { console.error("Use --package <name> or --host <host>, each with a value."); return 2; } (rest[i] === "--package" ? packages : hosts).push(rest[i + 1]); }
        const r = await getText(feed), entries = r.ok ? readChangelog(r.value, feed) : null;
        if (!entries?.length) { console.error(`Not added: ${r.ok ? "Watch can't find dated entries there. It reads RSS, Atom and Markdown, not web pages" : r.error}.`); return 1; }
        cfg.vendors = [...cfg.vendors.filter((v) => v.name.toLowerCase() !== name.toLowerCase()), { name, feed, packages, hosts }];
        saveConfig(cfg); console.log(`Reading ${name}: ${entries.length} entries found. ${packages.length || hosts.length ? "Used for projects that mention those packages or hosts." : "Used for every project."}`); return 0;
      }
      if (what === "remove" && name) {
        const no = refusal(); if (no) { console.error(no); return 2; }
        if (!cfg.vendors.some((v) => v.name.toLowerCase() === name.toLowerCase())) { console.error(`You haven't added ${name}.`); return 2; }
        cfg.vendors = cfg.vendors.filter((v) => v.name.toLowerCase() !== name.toLowerCase()); saveConfig(cfg); console.log(`Stopped reading ${name}`); return 0;
      }
      console.error("Use: vendor add <name> <address> [--package <name>] [--host <host>], or vendor remove <name>"); return 2;
    }
    case "sites": console.log(cfg.sites.length ? cfg.sites.join("\n") : "No websites are being watched. Add one with: site add <address>"); return 0;
    case "site": {
      const [what, address] = args, site = address ? siteAddress(address) : null;
      if (!["add", "remove"].includes(what) || !address) { console.error("Use: site add <address>, or site remove <address>"); return 2; }
      if (!site) { console.error(`Not a public https address: ${address}`); return 2; }
      if (what === "remove") {
        const no = refusal(); if (no) { console.error(no); return 2; }
        if (!cfg.sites.includes(site)) { console.error(`Not being watched: ${site}`); return 2; }
        cfg.sites = cfg.sites.filter((x) => x !== site);
      } else if (!cfg.sites.includes(site)) cfg.sites.push(site);
      saveConfig(cfg); console.log(`${what === "add" ? "Watching" : "Stopped watching"} ${site}`); return 0;
    }
    case "clouds": console.log(cfg.clouds.length ? cfg.clouds.map((c) => `${cloudName(c)}: ${c.id}`).join("\n") : "No cloud accounts are being watched. Add one with: cloud add supabase <project>, or cloud add vercel <team>"); return 0;
    case "cloud": {
      const [what, a, b] = args, kind = CLOUDS.find((k) => k === a);
      if (what === "remove" && a) {
        const no = refusal(); if (no) { console.error(no); return 2; }
        if (!cfg.clouds.some((c) => c.id === a)) { console.error(`Not being watched: ${a}`); return 2; }
        cfg.clouds = cfg.clouds.filter((c) => c.id !== a); saveConfig(cfg); console.log(`Stopped watching ${a}`); return 0;
      }
      if (what !== "add" || !kind || !b) { console.error("Use: cloud add supabase <project>, cloud add vercel <team>, or cloud remove <id>"); return 2; }
      const c = await findCloud(kind, b);
      if (typeof c === "string") { console.error(c); return 1; }
      cfg.clouds = [...cfg.clouds.filter((x) => x.kind !== c.kind || x.id !== c.id), c]; saveConfig(cfg);
      console.log(`Watching ${cloudName(c)}. Watch only reads its settings.`); return 0;
    }
    case "tool": {
      const [what, name, source] = args;
      if (what === "add" && name && source) {
        if (!/^[\w][\w.-]*$/.test(name) || !TOOL_SOURCE.test(source)) { console.error("Use: tool add <command> <npm:package | pypi:package | github:owner/repo>"); return 2; }
        cfg.tools[name] = source; saveConfig(cfg); console.log(`Checking ${name} against ${source}`); return 0;
      }
      if (what === "remove" && name) {
        const no = refusal(); if (no) { console.error(no); return 2; }
        if (!(name in cfg.tools)) { console.error(name in CLIS ? `${name} is built in. Hide its findings with ignore.` : `You haven't added ${name}.`); return 2; }
        delete cfg.tools[name]; saveConfig(cfg); console.log(`Stopped checking ${name}`); return 0;
      }
      console.error("Use: tool add <command> <source>, or tool remove <command>"); return 2;
    }
    case "fix": if (args[0] === "auto") { const no = args[1] === "on" ? refusal() : null; if (no) { console.error(no.replace("approve in", "approve auto in")); return 2; } return auto(args.slice(1), folder, (list) => saveConfig({ ...cfg, auto: list })); } else { const i = args.indexOf("--in"); if (i >= 0 && args[i + 1]) args[i + 1] = folder(args[i + 1]); return fix(args); }
    case "log": {
      const [what, repo] = args;
      if (what === "on") {
        const no = refusal(); if (no) { console.error(no.replace("approve in", `approve log ${repo ?? "<owner/name>"} in`)); return 2; }
        try { const why = unsafe(run, repo ?? ""); if (why) { console.error(why); return 1; } } catch (e) { if (!(e instanceof Stop)) throw e; console.error(e.message); return 1; }
        saveConfig({ ...cfg, log: { repo, name: cfg.log?.name ?? logName() } });
        console.log(loadHistory() ? sendLog(run) : `The private log is on: ${repo}. It starts with the next check.`); return 0;
      }
      if (what === "off") { saveConfig({ ...cfg, log: undefined }); console.log("The private log is off. What is on GitHub stays there."); return 0; }
      if (what === "now") { const say = sendLog(run); console.log(say ?? "The private log is off, or nothing has been checked yet."); return say ? (loadHistory()?.sent?.ok ? 0 : 1) : 1; }
      if (what === "show") { const h = loadHistory(); if (!h) { console.error("Nothing has been checked yet. Run a check first."); return 1; } process.stdout.write(details(h)); return 0; }
      if (what) { console.error("Use: log on <owner/name>, log off, log now or log show"); return 2; }
      const sent = loadHistory()?.sent;
      console.log(cfg.log ? `The private log goes to https://github.com/${cfg.log.repo}. It holds overall numbers only.${sent ? `\n${sent.at.slice(0, 10)}: ${sent.say}` : ""}` : "The private log is off. To turn it on: /maxwatch:approve log <owner/name>"); return 0;
    }
    case "results": { const h = loadHistory(); if (!h) { console.error("Nothing has been checked yet. Run a check first."); return 1; } const now = settle(h, run); saveHistory(now); process.stdout.write(results(now)); return 0; }
    case "totals": {
      let h = loadHistory();
      if (!h) { console.error("Nothing has been checked yet. Run a check first."); return 1; }
      h = settle(h, run); saveHistory(h);
      const at = args.indexOf("--into");
      if (at < 0) { process.stdout.write(totals(h)); return 0; }
      if (!args[at + 1]) { console.error("Which file? totals --into <file>"); return 2; }
      try { console.log(putTotals(folder(args[at + 1]), totals(h))); return 0; } catch (e) { if (!(e instanceof Stop)) throw e; console.error(e.message); return 1; }
    }
    case "approve": return approve(args);
    case "ignore": case "snooze": return hide(cmd, args);
    case "daily": {
      if (args[0] === "off") { const no = refusal(); if (no) { console.error(no); return 2; } }
      else if (args[0] !== "on") { console.log(`The daily check is ${cfg.daily ? "on" : "off"}. Use: daily on, or daily off`); return args.length ? 2 : 0; }
      saveConfig({ ...cfg, daily: args[0] === "on" });
      console.log(args[0] === "off" ? "The daily check is off." : `The daily check is on. It runs in the background of the first Claude Code session of each day.${loadBaseline() ? "" : " Run a check yourself first: that records your starting point."}`); return 0;
    }
    case "session-start": sessionStart(); return 0;
    case "session-daily": await sessionDaily(); return 0;
    case "serve": await serve(); return 0;
    case "block-agents": process.stdout.write(blockAgents() + "\n"); return 0;
    default: process.stdout.write(HELP); return cmd && !["help", "--help", "-h"].includes(cmd) ? 2 : 0;
  }
}

main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { console.error(`Watch stopped: ${(e as Error).message}`); process.exitCode = 1; });
