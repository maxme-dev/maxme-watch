# MAXME Watch

Tells you what changed under your Claude setup and your projects. Plugin updates wait until you approve them.

Your setup changes without you. A plugin update can add a hook that runs by itself. A remote MCP server can reword a tool that Claude reads. An AI model named in your code gets a shutdown date. Watch is a Claude Code plugin that puts those changes in one report, most urgent first, and lets you decide.

1. **It records** what you have now: plugins, skills, MCP servers and hooks.
2. **It checks** for new versions, changed files, retiring models, API changes and known vulnerabilities, in your setup and in the projects you add.
3. **It shows** what each change means: what a plugin update would newly be able to do, or which file and line of your code uses a retiring model.
4. **You decide.** Watch can prepare a fix for a project as a pull request, and you merge it. You approve plugin updates yourself, in a form that goes around Claude. Watch installs only the exact content you reviewed.

**Status:** early version. It has been tested on real plugins and projects, but has had little daily use.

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

If a lookup fails, the report says so. It never counts as "no problems".

## What it checks

| Area | What it reports |
| --- | --- |
| Plugins | New versions, with the hooks, permissions, MCP servers, scripts and web addresses each update would add, and what its scripts would newly do, with file and line. Also what changed on disk since you last accepted it, and marketplaces that update plugins without asking |
| Command-line tools | Newer versions of Claude Code, Codex, Gemini, GitHub, Supabase, Vercel, Netlify, Wrangler, Firebase, Stripe, npm, pnpm, Bun and uv, if you have them. Also when your Node version stops getting security fixes. You can add others |
| Remote MCP servers | Tools that were added, removed or reworded, for servers that need no sign-in |
| Skills, MCP servers, hooks | Changes since you last accepted them, with what a skill's changed scripts newly do, outdated or deprecated server packages, servers that can start a new version by themselves, broken links |
| Files that run by themselves | In projects you add: a VS Code task that starts when the folder opens, hooks and MCP servers for Gemini, Cursor and Codex, Cursor rules that always apply, and skills kept in the project. Also Claude settings that start a command or send Claude's traffic to another address. The first check shows what already runs by itself, then you hear about new and changed ones |
| AI models | Retired and retiring models named in your code, with file, line, date and suggested replacement |
| Vendor changelogs | Entries from OpenAI, Anthropic, Supabase and Vercel that look like breaking changes, for projects that use them. If an entry names a field or endpoint found in your code, you get the file and line. You can add other vendors |
| Packages | Known vulnerabilities, deprecated packages, and major versions behind, for npm and Python. Packages listed only in sample files, such as an agent skill's examples or test fixtures, are one note instead of an alarm each |
| Keys in code | Passwords, tokens and private keys written in a project's files. Watch knows 62 kinds by their shape, such as OpenAI, Stripe, Google, GitHub and Vercel, and guesses at others from the name next to them. You get the kind, file and line, never the key itself |
| Logins | Code that reads a cookie such as `admin_session` or `user_id` with no sign that its value is checked, for JavaScript, TypeScript and Python |
| API addresses | A list to read, not an alarm: Next.js API routes and Supabase functions that change data, send something or cost money, with no sign that the caller is checked |
| GitHub Actions | Workflows that could run a stranger's code or text while your keys are there, and outside actions without a fixed version |
| Waiting time | Projects whose package manager would install a version in its first hours, when a stolen package is most often still online. For npm, pnpm, Yarn, Bun, uv and Poetry, with the setting that changes it |
| Cloud accounts | Security settings of a Supabase project or a Vercel team, such as a table anyone can read, or previews anyone can open. Only for accounts you add |
| Your websites | Missing browser protections: HSTS, CSP, protection against being shown inside another site, and `nosniff`. Code that the pages load from a place they didn't use before. Files anyone can download that should not be public, such as `.env`, `.git` or a database copy. Secret keys in the pages or their scripts. Only for sites you add |

### What scripts newly do

When a plugin or skill changes, Watch compares its old and new scripts and lists what is new. These come first, under "Look at this first":

- It downloads code and runs it straight away
- It hides what it runs: decoded text run as code, scrambled names, invisible characters
- It names a place that holds keys or passwords, such as `~/.ssh`, the macOS keychain or your browser's saved passwords
- It names a place that makes things run by themselves later, such as `.zshrc`, start-up items, git hooks or Claude Code's settings
- It brings a program or a `node_modules` folder that Watch can't read

Then come the ordinary things: programs it starts, settings with keys that it reads, files it writes or deletes, and whether it uses the internet. An update from the first list is never installed or accepted together with others.

Watch reads the scripts and never runs them. A good reason is common, so look at the line before you decide. Watch lists its own updates too: its code names many of these places because it looks for them.

New releases wait 7 days before Watch suggests them. Security fixes skip the wait, never the approval.

## Install

In your own terminal:

```bash
claude plugin marketplace add maxme-dev/maxme
claude plugin install maxme-watch@maxme
```

This is the MAXME marketplace. It also offers [MAXME Keep](https://github.com/maxme-dev/maxme), which gives Claude only the rules you approve and blocks risky commands. Each plugin works without the other.

Installed before as `maxme-watch@maxme-watch`? Keep it: it still gets every new version. You don't need both, and with both, Claude Code runs the hooks of only one.

That covers every project. To use it in one project only, run the second line in that project's folder with `--scope local`. It needs Claude Code, Node 20 or later, and git. The automatic tests run on Linux and macOS. Windows is untested.

Then restart Claude Code and run `/maxme-watch:check`. The first check records what you have now as the starting point.

It runs in Claude Code on your computer. In claude.ai chat it can't see your setup.

## Use

| In Claude Code | What it does |
| --- | --- |
| `/maxme-watch:check` | Looks everything up and explains what needs you. Add a folder to start watching a project |
| `/maxme-watch:approve 1 3` | Asks you in a form about findings 1 and 3. Without numbers, about everything that waits for approval |
| `/maxme-watch:stop` | Turns off the daily check, or stops watching a project, website, cloud account, changelog or tool |
| `/maxme-watch:fix 2` | Prepares a fix for finding 2, tests it and opens a pull request. Never merges |

### Fix a finding

`/maxme-watch:fix 2` works in a separate copy of the project, so your own folder and unfinished work stay as they are.

1. It starts from the newest version on your git server, on a new branch such as `watch/lodash-4.17.21`. If the problem is already solved there, it says so and stops.
2. It runs the project's own tests, lint and build, to learn what works before the change.
3. It makes the change. Small updates to vulnerable packages happen by themselves. For anything else, Claude shows you the plan first and waits for your yes.
4. It takes the first fixed version that is not withdrawn and has no known vulnerability of its own. It looks up every new package version before installing it, then runs the same checks again.
5. It opens a pull request with the results. If something worked before and doesn't now, it opens none.

| Finding | What happens |
| --- | --- |
| Vulnerable package, small update | Done by itself with npm, pnpm, uv, or versions pinned in `requirements.txt` |
| Major update, another package manager, or a package that others hold back | Plan first, then a draft pull request |
| AI model, API change, website protections | Plan first, then a draft pull request |
| New code on a website | You say whether you added it. If not, it was probably a break-in, and Claude helps you find how |
| Secret key on a website | You make a new key and switch the old one off. Claude helps you move the call to the server |
| Public file on a website | You take it offline and replace the keys in it. A fix only stops it from being published again |
| API address with no check | You say who may call it. Then the same as login code |
| GitHub Actions workflow | Plan first, then a draft. If a stranger could use it, the same as login code |
| Waiting time for packages | Nothing. It is one line in your own settings, and the finding names it |
| Cloud account setting | Nothing. Change it in your account, or in a database migration |
| Login code | Plan first, then a draft. In a public project it stays on your computer, so nobody sees the problem before it is fixed |
| Key in the code | You make a new key and switch off the old one. Then the same as login code |

- The pull request is a draft unless Watch made the change itself, the project's tests passed and every other check did too
- In a public project, the commit uses your GitHub no-reply address, unless the project's history already shows your usual one
- It never merges, deploys, pushes to your main branch or replaces a key
- It leaves out scripts that look like they deploy, publish or change a database, and says which. It goes by their text, so a script that hides this can still run
- The checks run your project's code and its packages on your computer, as they do when you run them yourself
- It needs a project in git. Pull requests need GitHub and its `gh` tool, signed in. Without them, the fix stays on the branch
- The daily check never fixes anything. A fix starts only when you type the command

### Add a website

Ask Claude to "watch acme.com with Watch", or run this in a terminal, with the path of the installed plugin:

```bash
node <path>/watch.mjs site add acme.com
```

Each check then does four things, without signing in. Only add sites you run.

- **Protections:** reads what the home page tells browsers.
- **Unknown code:** reads the home page and up to 19 more, from its links and the sitemap, and lists where they load code from. The first check shows you that list, because Watch can't tell whether it is safe. After that you hear only about a new place. Accept it with `/maxme-watch:approve` if you added it.
- **Secret keys:** looks in those pages, and in the script files they name on your own address, for keys that belong on a server, such as a Stripe live key or a Supabase service role key. It names the kind and the file, never the key, and never tries one. Most keys that are meant to be public are left alone. A Google API key is a note, because it is only safe in public when you have limited it.
- **Public files:** asks for about 40 names that attackers try too, such as `/.env`, `/.git/HEAD` and `/backup.sql`. It reads the first 4 KB at most, to tell a real file from an error page, and keeps none of it.

A firewall can take this for an attack and block your address for a while. The report then says what could not be checked.

### Add a cloud account

Ask Claude to "watch my Supabase project shop with Watch", or run one of these in a terminal, with the path of the installed plugin:

```bash
node <path>/watch.mjs cloud add supabase <project name or ID>
node <path>/watch.mjs cloud add vercel <team>
```

This is off until you add an account. Watch runs the vendor's own command-line tool, `supabase` or `vercel`, with the sign-in you already have there, and asks for its security report. It never sees or stores a key, and it changes nothing in the account. Your sign-in itself can do more than read. For Supabase you can limit it: sign in with a token that has only **Advisors** and **Projects**, both read only.

- You need a recent `supabase` or `vercel` tool. If it is missing, too old or signed out, the report says so
- For Vercel, findings about team members and access tokens give a number, not names
- Remove an account with `/maxme-watch:stop`

### Add a vendor or a tool

Ask Claude to do it, or use a terminal and the path of the installed plugin:

```bash
node <path>/watch.mjs vendor add Stripe <address of its changelog> --package stripe --host api.stripe.com
node <path>/watch.mjs tool add terraform github:hashicorp/terraform
```

A changelog has to be RSS, Atom or Markdown with dated entries. Watch reads it once before adding it, and says so if it can't. Without `--package` or `--host`, it counts for every project. A tool's versions can come from `npm:`, `pypi:` or `github:`.

### Turn off automatic plugin updates

To approve updates before they arrive, turn auto-update off for each marketplace: `/plugin`, Marketplaces. While it is on, Watch can only tell you afterwards.

## How you get notified

Watch has no server, so it sends no email or push message. There are four ways to hear from it:

**1. At the start of a Claude Code session, automatically.** One line appears when:

- a plugin, skill, MCP server, hook or file that runs by itself changed since you last accepted it, with a count of those that gained new powers
- the last check found a remote MCP server with changed tools, or a security finding, that is still open
- the last full check was over a week ago, or there hasn't been one

When there is nothing to say, it stays silent. This line comes from files on your computer; showing it sends nothing.

```text
MAXME Watch: 2 things changed since you last accepted your setup, 1 with new powers: plugin example@tools. Run /maxme-watch:check.
```

**2. Once a day, if you turn it on.** New releases, retired models, changed remote tools, new vulnerabilities, keys in code, unchecked logins, new code, keys or public files on your websites and cloud settings are only found by a full check. `/maxme-watch:check` runs one; to have it run by itself, ask Claude to "turn on Watch's daily check", or run this in a terminal, with the path of the installed plugin:

```bash
node <path>/watch.mjs daily on
```

The first Claude Code session you open each day then runs the check in the background. If it finds something new, Claude hears how many things with your next message, and the next session you start shows a line naming them. Each is mentioned once. Run `/maxme-watch:check` for the full report and explanations.

- A day without a Claude Code session has no check. If the session closes or you're offline, a later session tries again, at most once an hour
- It only looks. It uses no AI, and it leaves your last report alone, so the numbers you approve by don't move
- It sends the same things as a check you run yourself
- `/maxme-watch:stop` turns it off

**3. On a schedule, if you set one up.** For a full written report with no session open, ask Claude in a local session of the Claude desktop app:

> Every Monday at 9:10, run /maxme-watch:check in this folder and start your answer with the most urgent finding.

Make it a local task, because a cloud task can't see your Claude setup. It runs while the app is open and the computer is awake. The report is in that run's session, under Scheduled. The desktop app can show a system notification when a session finishes; allow notifications for Claude in your computer's settings. Click **Run now** once first, so you can approve the command it needs.

**4. When you ask.** Run `/maxme-watch:check` at any time.

To quiet it: hide a finding with `/maxme-watch:approve` and its number, or use `exclude <folder>` to switch off the session line in one folder. An ignored finding comes back if something about it changes.

## How approval works

Type `/maxme-watch:approve`. A form lists what waits, with one choice for each kind: accept all of them, choose one by one, or decide later. Scripts that need a look first are a kind of their own, and so are new hooks, scripts and permissions. The first kind, and very new versions, are never accepted together. "Choose one by one" shows everything about each finding, where you can also hide it. Nothing is chosen beforehand. The form comes from the plugin and your answer goes straight back to it, so Claude takes no part.

The terminal version of Claude Code cuts off long forms, so there you get a line to paste in a terminal instead. The terminal commands `approve`, `ignore` and `snooze` still work, and refuse to run inside Claude Code.

Before installing, Watch downloads the update again and stops if it is not the exact content you reviewed. Afterwards it compares the installed files with it.

This stops accidents and an over-eager agent. It is not a sandbox: a program already running as you could get around it.

## What leaves your computer

- Package names and versions, to npm, PyPI and osv.dev. Names from another registry in `.npmrc`, or added with `private <name>`, are never sent
- Requests to the plugins' own git addresses, using your git login for private ones
- Visits to up to 20 pages, the sitemap and the site's own script files, of each website you added, and requests for a short list of file names there
- A request for the security report of each cloud account you added, sent by the vendor's own tool with your sign-in
- Requests for the model list (deprecations.info, or GitHub if it's down), the changelogs of vendors your projects use, and the versions of your command-line tools
- A request for the list of tools, to each remote MCP server that is set up without a key. No key is ever sent and no tool is called

A check never sends your code, file names or settings. `/maxme-watch:fix` does put its change on GitHub, in your own project, as a branch and a pull request. It also asks osv.dev about new package versions, and your package manager downloads them. No account and no tracking. In Claude Code, Claude does read the report, like any other command's output. Watch keeps its files in `~/.maxme-watch`.

## What it doesn't do

- See connectors you added on claude.ai, or the tools of MCP servers that need a sign-in. The report names those servers
- Check command-line tools it doesn't know. Add them yourself
- Tell whether what you had on the first run was safe. It records that as the starting point
- Tell whether a script is harmful. It looks for known patterns in plugins and skills, so a script that hides well gets through, and an empty list doesn't mean safe. It doesn't read `node_modules`, instructions written for Claude, or scripts that a hook of your own starts
- Follow every file an AI tool reads. It looks in the main folder of a project, not in folders below it. It doesn't report changes to `CLAUDE.md` or `AGENTS.md`, or a reworded skill in a project, because those change all the time
- Promise that a fix is right. It shows what your tests say, and many projects have few. Read the pull request before you merge
- Prove that an API change is safe for you. It looks for the names an entry mentions, so it misses changes described only in words, and calls built from variables
- Replace a security review. The key, login, API address and GitHub Actions checks look for known patterns, so they miss things and are sometimes wrong. A finding marked "Less certain" needs a look at the code
- Search git history for old keys, or tell whether a key still works
- Test a website for holes. It reads up to 20 pages and asks for a fixed list of file names, so it misses other pages and other names
- Find every key on a website. It reads the scripts that the pages name, on the site's own address, and knows the common kinds of key. It misses scripts that load later, and never tries a key to see if it works
- See all code on a website. It misses code that other code adds later, a changed file on your own address or at a place you already accepted, and code that is shown only to some visitors
- Call your API. It reads the code, and only for Next.js and Supabase functions. It leaves out addresses that only read data, and ones named like a login, sign-up, contact form or checkout
- Judge your cloud by itself. It passes on what Supabase and Vercel report, and knows no other cloud
- Read changelogs that exist only as a web page
- Hold updates for plugins synced from claude.ai, or compare npm and archive plugin sources. It says so when it can't

## Privacy and security

See [PRIVACY.md](https://github.com/maxme-dev/maxme-watch/blob/main/PRIVACY.md) and [SECURITY.md](https://github.com/maxme-dev/maxme-watch/blob/main/SECURITY.md).

## Licence

MAXME Watch is free to use, also at work, and you can change it for your own use. You can share it free of charge for non-commercial purposes, but you can't sell it. The [licence](https://github.com/maxme-dev/maxme-watch/blob/main/LICENSE) has the exact terms. Versions up to 0.5.1 stay under the MIT licence.

By contributing, you agree that your own work is available under the MIT License, so that it can be part of MAXME Watch and of paid MAXME products.

## Develop

```bash
npm install
npm run lint && npm test && npm run build
```

`plugin/watch.mjs` is the built file that Claude Code runs. Rebuild it after every change in `src/`, and raise the version in `plugin/.claude-plugin/plugin.json` or the installed copy won't update.
