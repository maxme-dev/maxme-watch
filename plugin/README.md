# MAXME Watch

Tells you what changed under your Claude setup and your projects. Plugin updates wait until you approve them.

**Status:** early version. It has been tested on real plugins and projects, but has had little daily use.

## What it checks

| Area | What it reports |
| --- | --- |
| Plugins | New versions, with the hooks, permissions, MCP servers, scripts and web addresses each update would add. Also what changed on disk since you last accepted it, and marketplaces that update plugins without asking |
| Skills, MCP servers, hooks | Changes since you last accepted them, outdated or deprecated server packages, servers that can start a new version by themselves, broken links |
| AI models | Retired and retiring models named in your code, with file, line, date and suggested replacement |
| Vendor changelogs | Entries from Supabase and Vercel that look like breaking changes, for projects that use them |
| Packages | Known vulnerabilities, deprecated packages, and major versions behind, for npm and Python |

New releases wait 7 days before Watch suggests them. Security fixes skip the wait, never the approval.

## Install

In your own terminal:

```bash
claude plugin marketplace add maxme-dev/maxme-watch
claude plugin install maxme-watch@maxme-watch
```

That covers every project. To use it in one project only, run the second line in that project's folder with `--scope local`. It needs Claude Code, Node 20 or later, and git. It is tested on Linux and macOS, not yet on Windows.

Then restart Claude Code and run `/maxme-watch:check`. The first check records what you have now as the starting point.

It runs in Claude Code on your computer. In claude.ai chat it can't see your setup.

## Use

| In Claude Code | What it does |
| --- | --- |
| `/maxme-watch:check` | Looks everything up and explains what needs you. Add a folder to start watching a project |
| `/maxme-watch:approve 1 3` | Gives you the terminal command to approve findings 1 and 3 |
| `/maxme-watch:fix 2` | Fixes one finding in a project, on its own branch. Never merges |

To approve updates before they arrive, turn auto-update off for each marketplace: `/plugin`, Marketplaces. While it is on, Watch can only tell you afterwards.

## How you get notified

Watch has no server, so it sends no email or push message. There are three ways to hear from it:

**1. At the start of a Claude Code session, automatically.** One line appears when:

- a plugin, skill, MCP server or hook changed since you last accepted it, with a count of those that gained new powers
- the last check found a known vulnerability that is still open
- the last full check was over a week ago, or there hasn't been one

When there is nothing to say, it stays silent. This looks only at files on your computer and goes online for nothing.

```text
MAXME Watch: 2 things changed since you last accepted your setup, 1 with new powers: plugin example@tools. Run /maxme-watch:check.
```

**2. On a schedule, if you set one up.** New releases, retired models and new vulnerabilities are only found by a full check. To run one every week, ask Claude in a local session of the Claude desktop app:

> Every Monday at 9:10, run /maxme-watch:check in this folder and start your answer with the most urgent finding.

Make it a local task, because a cloud task can't see your Claude setup. It runs while the app is open and the computer is awake. The report is in that run's session, under Scheduled. The desktop app can show a system notification when a session finishes; allow notifications for Claude in your computer's settings. Click **Run now** once first, so you can approve the command it needs.

**3. When you ask.** Run `/maxme-watch:check` at any time.

To quiet it: `ignore` or `snooze` a finding, or `exclude <folder>` to switch off the session line in one folder. An ignored finding comes back if something about it changes.

## How approval works

Approving, ignoring and snoozing need a person at a terminal. They refuse to run inside Claude Code. Before installing, Watch downloads the update again and stops if it is not the exact content you reviewed. Afterwards it compares the installed files with it.

This stops accidents and an over-eager agent. It is not a sandbox: a program already running as you could get around it.

## What leaves your computer

- Package names and versions, to npm, PyPI and osv.dev. Names from another registry in `.npmrc`, or added with `private <name>`, are never sent
- Requests to the plugins' own git addresses, using your git login for private ones
- Requests for the model list (deprecations.info, or GitHub if it's down) and the Supabase and Vercel changelogs

Your code, file names and settings are not sent. No account and no tracking. In Claude Code, Claude does read the report, like any other command's output. Watch keeps its files in `~/.maxme-watch`.

## What it doesn't do

- Contact remote MCP servers, so it can't see one change its tools
- Tell whether what you had on the first run was safe. It records that as the starting point
- Read what a script does. It shows that a script is new or changed, not that it's harmful
- Match vendor changelog entries to your code. Those are picked by their wording
- Hold updates for plugins synced from claude.ai, or compare npm and archive plugin sources. It says so when it can't

## Privacy and security

See [PRIVACY.md](https://github.com/maxme-dev/maxme-watch/blob/main/PRIVACY.md) and [SECURITY.md](https://github.com/maxme-dev/maxme-watch/blob/main/SECURITY.md).

## Develop

```bash
npm install
npm run lint && npm test && npm run build
```

`plugin/watch.mjs` is the built file that Claude Code runs. Rebuild it after every change in `src/`, and raise the version in `plugin/.claude-plugin/plugin.json` or the installed copy won't update.
