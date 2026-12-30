<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/maxme-dev/maxwatch/main/images/logo-dark.svg">
    <img src="https://raw.githubusercontent.com/maxme-dev/maxwatch/main/images/logo-light.svg" width="280" alt="MAXME">
  </picture>
</h1>

# MaxWatch

**Tells you what changed under your Claude setup and your projects. Plugin updates wait until you approve them.**

Your setup changes without you. A plugin update can add a hook that runs by itself. A remote MCP server can reword a tool that Claude reads. An AI model named in your code gets a shutdown date. MaxWatch is a Claude Code plugin that puts those changes in one report, scored and most urgent first, and lets you decide. In the projects you add, it also looks for problems that are already there, such as packages with known vulnerabilities, keys left in the code and database rules that let anyone in.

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

Each finding about your projects also gets a score from 0 to 100 and a level, Critical, High, Medium or Low, with the reasons. The same report is saved as a page on your computer, grouped by project, with the recommended fix and who does it. The guide explains [how the score works](https://github.com/maxme-dev/maxwatch/blob/main/GUIDE.md#the-score).

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/maxme-dev/maxwatch/main/images/how-watch-works-dark.svg">
  <img src="https://raw.githubusercontent.com/maxme-dev/maxwatch/main/images/how-watch-works-light.svg" width="440" alt="How MaxWatch works. 1. It records what you have now. 2. It checks for changes. 3. It reports them, most urgent first. 4. You decide: install an update you reviewed, get a fix as a pull request that you merge, or hide the finding until it changes. The next check starts again.">
</picture>

For projects on GitHub, Watch reads the main branch there, so a fix counts once it is merged. The guide says [which files it reads from where](https://github.com/maxme-dev/maxwatch/blob/main/GUIDE.md#where-it-reads-your-projects).

You approve in a form that goes around Claude. Watch installs only the exact content you reviewed.

## Install

You need Claude Code, Node 20 or later, and git. It is tested on Linux and macOS, not on Windows. Type this in Claude Code, then restart it:

```text
/plugin marketplace add maxme-dev/maxme
/plugin install maxwatch@maxme
```

In your next session, Claude offers to run the first check. If it doesn't, type this:

```text
/maxwatch:check
```

Claude asks which of your recent projects to look after, runs the check, and shows at most three problems, the most urgent first. It changes nothing. You don't need to connect GitHub for this. What you have now is recorded as the starting point.

To approve plugin updates before they arrive, turn auto-update off for each marketplace: `/plugin`, Marketplaces. While it is on, Watch can only tell you afterwards.

Installed before, as MAXME Watch? Type `/plugin marketplace update maxme` in Claude Code, then `/reload-plugins`. After that, type `/maxwatch:` in place of `/maxme-watch:`. If you had it as `maxme-watch@maxme-watch`, keep that marketplace: it still gets every new version, and you don't need both. The [guide](https://github.com/maxme-dev/maxwatch/blob/main/GUIDE.md#installing) covers this and installing in one project only.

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
| Keys left on your computer | The same 60 kinds with a shape of their own, outside your projects: in command history, in Claude Code's saved chats, and in the settings of Claude Code, Cursor, Codex and Gemini. You get the kind, file and line, never the key itself. A settings file is only a note, because many tools are set up that way |
| Logins | Code that reads a cookie such as `admin_session` or `user_id` with no sign that its value is checked, for JavaScript, TypeScript and Python |
| API addresses | A list to read, not an alarm: Next.js API routes and Supabase functions that change data, send something or cost money, with no sign that the caller is checked |
| Database rules | In your Supabase migrations: tables without row level security, and policies that let everyone change rows or read private details such as email addresses. In your Firebase rules: data that anyone, or anyone who signs up, can read or change. It reads the files, not the live database, and needs no sign-in |
| Keys in the wrong place | Secret names that a build puts into the pages, such as `NEXT_PUBLIC_..._SERVICE_ROLE_KEY`, and `.env` files with keys that git shares or would take along. You get the file, never the key |
| Code strangers can use | Any website being let in with a visitor's sign-in. As notes to read: text put into a page as code with no sign of cleaning, and records opened by ID with no sign of an owner check |
| GitHub Actions | Workflows that could run a stranger's code or text while your keys are there, and outside actions without a fixed version |
| Waiting time | Projects whose package manager would install a version less than a day old, when a stolen package is most often still online. For npm, pnpm, Yarn, Bun, uv and Poetry, with the setting that changes it. Packages you exempt are listed separately |
| Cloud accounts | Security settings of a Supabase project or a Vercel team, such as a table anyone can read, or previews anyone can open. Only for accounts you add |
| Your websites | Missing browser protections: HSTS, CSP, protection against being shown inside another site, and `nosniff`. Code that the pages load from a place they didn't use before. Files anyone can download that should not be public, such as `.env`, `.git` or a database copy. Secret keys in the pages or their scripts. Only for sites you add |

If a lookup fails, the report says so. It never counts as "no problems". The guide says more about [what scripts newly do](https://github.com/maxme-dev/maxwatch/blob/main/GUIDE.md#what-scripts-newly-do).

## The commands

| In Claude Code | What it does |
| --- | --- |
| `/maxwatch:check` | Looks everything up and explains what needs you. Add a folder to start watching a project |
| `/maxwatch:approve 1 3` | Asks you in a form about findings 1 and 3. Without numbers, about everything that waits for approval |
| `/maxwatch:stop` | Turns off the daily check, or stops watching a project, website, cloud account, changelog or tool |
| `/maxwatch:fix 2` | Prepares a fix for finding 2, tests it and opens a pull request. Small package updates, fixed versions for GitHub Actions and a waiting time for new packages need no plan from you. Never merges |
| `/maxwatch:approve auto` | Lets Watch open pull requests by itself for small package updates, in one project you pick. Off to begin with. Never merges |
| `/maxwatch:approve log <owner/name>` | Keeps a page with overall numbers, what was found, fixed and is open, in a private GitHub repository of yours. Off to begin with |

`/maxwatch:check` runs only when you ask. To have it look once a day, ask Claude to "turn on Watch's daily check". It then also checks again when a project with open problems changed on GitHub, so that a merged fix shows up at your next session. The guide explains [how you get notified](https://github.com/maxme-dev/maxwatch/blob/main/GUIDE.md#how-you-get-notified) and [what a fix does](https://github.com/maxme-dev/maxwatch/blob/main/GUIDE.md#fix-a-finding).

## Limits

- **A score says how soon to look.** Watch compares versions. Whether an attacker can reach the problem in your project is for you to judge.
- **It finds known patterns.** You judge whether a finding is harmful. A script written to hide can get past it, so an empty report doesn't prove that something is safe.
- **The first check is the starting point.** It records what you have now, so look through that list once.
- **It doesn't replace a security review.** Look at the code before you act on a finding.
- **Some things are out of its reach:** connectors you added on claude.ai, and the tools of MCP servers that need a sign-in.
- **It isn't a sandbox.** A program that already runs as you could get around it.

The guide has [all the limits](https://github.com/maxme-dev/maxwatch/blob/main/GUIDE.md#what-it-doesnt-do).

## What leaves your computer

- Package names and versions, to npm, PyPI and osv.dev. Names from another registry in `.npmrc`, or added with `private <name>`, are never sent
- Requests to the plugins' own git addresses, using your git login for private ones
- For projects on GitHub, a download request for their main branch, using the git or `gh` sign-in you already have. Watch keeps that copy on your computer. With the daily check on, it also asks GitHub at the start of a session whether a project with open problems changed
- Visits to up to 20 pages, the sitemap and the site's own script files, of each website you added, and requests for a short list of file names there
- A request for the security report of each cloud account you added, sent by the vendor's own tool with your sign-in
- Requests for the model list (deprecations.info, or GitHub if it's down), the changelogs of vendors your projects use, and the versions of your command-line tools
- A request for the public list of problems that attackers already use, when a vulnerable package was found. The whole list is downloaded, so nothing about you is sent
- The name of a project on GitHub, to GitHub, when a key was found in its code, to see whether the project is public
- A request for the list of tools, to each remote MCP server that is set up without a key. No key is ever sent and no tool is called

A check never sends your code, file names or settings, and the report page loads nothing. The [private log](https://github.com/maxme-dev/maxwatch/blob/main/GUIDE.md#the-private-log), if you turn it on, sends overall numbers, without any names, to a private GitHub repository of yours. `/maxwatch:fix`, and automatic pull requests if you turn them on, do put a change on GitHub, in your own project, as a branch and a pull request. They also ask osv.dev about new package versions, and your package manager downloads them. No account and no tracking. In Claude Code, Claude does read the report, like any other command's output. Watch keeps its files in `~/.maxme-watch`.

[PRIVACY.md](https://github.com/maxme-dev/maxwatch/blob/main/PRIVACY.md) and [SECURITY.md](https://github.com/maxme-dev/maxwatch/blob/main/SECURITY.md) have the details.

## Also from MAXME

[MaxKeep](https://github.com/maxme-dev/maxkeep) turns what you tell Claude into rules you approve, and stops risky commands before they run. Watch looks after what changes from outside, MaxKeep after what comes from your own work. Each works without the other:

```text
/plugin install maxkeep@maxme
```

## More

- [Guide](https://github.com/maxme-dev/maxwatch/blob/main/GUIDE.md): commands, settings and limits in full
- [Changelog](https://github.com/maxme-dev/maxwatch/blob/main/CHANGELOG.md)

## Licence

MaxWatch is free to use, also at work, and you can change it for your own use. You can share it free of charge for non-commercial purposes, but you can't sell it. The [licence](https://github.com/maxme-dev/maxwatch/blob/main/LICENSE) has the exact terms. Versions up to 0.5.1 stay under the MIT licence.

By contributing, you agree that your own work is available under the MIT License, so that it can be part of MaxWatch and of paid MAXME products.
