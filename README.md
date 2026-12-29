<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/maxme-dev/maxme-watch/main/images/logo-dark.svg">
    <img src="https://raw.githubusercontent.com/maxme-dev/maxme-watch/main/images/logo-light.svg" width="280" alt="MAXME">
  </picture>
</h1>

# MAXME Watch

**Tells you what changed under your Claude setup and your projects. Plugin updates wait until you approve them.**

Your setup changes without you. A plugin update can add a hook that runs by itself. A remote MCP server can reword a tool that Claude reads. An AI model named in your code gets a shutdown date. MAXME Watch is a Claude Code plugin that puts those changes in one report, most urgent first, and lets you decide.

> **This is an early version.** It has been tested on real plugins and projects, but has had little daily use.

## What a report looks like

Part of a real one, shortened:

```text
## Changed since you last accepted it

1. tools of MCP server everything: Changed since you accepted it
   - Tools changed (23): + add, + annotatedMessage, ~ echo, - get-annotated-message, …

## Has a deadline

2. model gpt-oss-120b: Being retired. Azure: shuts down 2027-09-15
   - Found in: ai-chatbot/lib/ai/models.ts:52 (live)

## Updates

3. command-line tool gh: A newer version is available
   - 2.89.0 → 2.108.0, released 2026-12-16

## Could not check

4. tools of MCP server vercel: Not checked: could not connect
```

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/maxme-dev/maxme-watch/main/images/how-watch-works-dark.svg">
  <img src="https://raw.githubusercontent.com/maxme-dev/maxme-watch/main/images/how-watch-works-light.svg" width="440" alt="How MAXME Watch works. 1. It records what you have now. 2. It checks for changes. 3. It reports them, most urgent first. 4. You decide: install an update you reviewed, get a fix as a pull request that you merge, or hide the finding until it changes. The next check starts again.">
</picture>

You approve in a form that goes around Claude. Watch installs only the exact content you reviewed.

## Install

You need Claude Code, Node 20 or later, and git. It is tested on Linux and macOS, not on Windows. Type this in Claude Code, then restart it:

```text
/plugin marketplace add maxme-dev/maxme
/plugin install maxme-watch@maxme
```

Then run your first check. It records what you have now as the starting point:

```text
/maxme-watch:check
```

To approve plugin updates before they arrive, turn auto-update off for each marketplace: `/plugin`, Marketplaces. While it is on, Watch can only tell you afterwards.

Installed before as `maxme-watch@maxme-watch`? Keep it: it still gets every new version, and you don't need both. The [guide](https://github.com/maxme-dev/maxme-watch/blob/main/GUIDE.md#installing) covers this and installing in one project only.

## What it checks

| Area | What you hear about |
| --- | --- |
| Your Claude setup | Plugins, skills, MCP servers and hooks that are new, changed or outdated, and what a changed script would newly do |
| Your projects | Retiring AI models, API changes, vulnerable packages, and files that run by themselves, with file and line where it can |
| Security in your code | Keys written in files, logins and API addresses that don't seem to check the caller, risky GitHub Actions |
| Keys left on your computer | Keys that ended up in command history, in Claude Code's saved chats or in the settings of AI tools. You get the kind and the place, never the key |
| Your tools | Newer versions of Claude Code, GitHub, Supabase, Vercel and other command-line tools |
| Websites and cloud accounts | Unknown code, public files, exposed keys, and Supabase or Vercel security settings. Only for those you add |

If a lookup fails, the report says so. It never counts as "no problems". The guide has the [full list](https://github.com/maxme-dev/maxme-watch/blob/main/GUIDE.md#what-it-checks).

## The commands

| In Claude Code | What it does |
| --- | --- |
| `/maxme-watch:check` | Looks everything up and explains what needs you. Add a folder to start watching a project |
| `/maxme-watch:approve 1 3` | Asks you in a form about findings 1 and 3. Without numbers, about everything that waits for approval |
| `/maxme-watch:stop` | Turns off the daily check, or stops watching a project, website, cloud account, changelog or tool |
| `/maxme-watch:fix 2` | Prepares a fix for finding 2, tests it and opens a pull request. Never merges |

`/maxme-watch:check` runs only when you ask. To have it look once a day, ask Claude to "turn on Watch's daily check". The guide explains [how you get notified](https://github.com/maxme-dev/maxme-watch/blob/main/GUIDE.md#how-you-get-notified) and [what a fix does](https://github.com/maxme-dev/maxme-watch/blob/main/GUIDE.md#fix-a-finding).

## What it can't do

- **It can't tell whether something is harmful.** It looks for known patterns, so a script that hides well gets through. An empty report doesn't mean safe.
- **It can't vouch for your starting point.** The first check records what you have, good or bad.
- **It isn't a security review.** The checks of your code miss things and are sometimes wrong.
- **It can't see everything.** It misses connectors you added on claude.ai, and the tools of MCP servers that need a sign-in.
- **It isn't a sandbox.** A program already running as you could get around it.

The guide has [all the limits](https://github.com/maxme-dev/maxme-watch/blob/main/GUIDE.md#what-it-doesnt-do).

## What leaves your computer

- Package names and versions, to npm, PyPI and osv.dev. Names from another registry in `.npmrc`, or added with `private <name>`, are never sent
- Requests to the plugins' own git addresses, using your git login for private ones
- Visits to up to 20 pages, the sitemap and the site's own script files, of each website you added, and requests for a short list of file names there
- A request for the security report of each cloud account you added, sent by the vendor's own tool with your sign-in
- Requests for the model list (deprecations.info, or GitHub if it's down), the changelogs of vendors your projects use, and the versions of your command-line tools
- A request for the list of tools, to each remote MCP server that is set up without a key. No key is ever sent and no tool is called

A check never sends your code, file names or settings. `/maxme-watch:fix` does put its change on GitHub, in your own project, as a branch and a pull request. It also asks osv.dev about new package versions, and your package manager downloads them. No account and no tracking. In Claude Code, Claude does read the report, like any other command's output. Watch keeps its files in `~/.maxme-watch`.

[PRIVACY.md](https://github.com/maxme-dev/maxme-watch/blob/main/PRIVACY.md) and [SECURITY.md](https://github.com/maxme-dev/maxme-watch/blob/main/SECURITY.md) have the details.

## Also from MAXME

[MAXME Keep](https://github.com/maxme-dev/maxme-keep) turns what you tell Claude into rules you approve, and stops risky commands before they run. Watch looks after what changes from outside, MAXME Keep after what comes from your own work. Each works without the other:

```text
/plugin install maxme@maxme
```

## More

- [Guide](https://github.com/maxme-dev/maxme-watch/blob/main/GUIDE.md): every check, command, setting and limit
- [Changelog](https://github.com/maxme-dev/maxme-watch/blob/main/CHANGELOG.md)

## Licence

MAXME Watch is free to use, also at work, and you can change it for your own use. You can share it free of charge for non-commercial purposes, but you can't sell it. The [licence](https://github.com/maxme-dev/maxme-watch/blob/main/LICENSE) has the exact terms. Versions up to 0.5.1 stay under the MIT licence.

By contributing, you agree that your own work is available under the MIT License, so that it can be part of MAXME Watch and of paid MAXME products.
