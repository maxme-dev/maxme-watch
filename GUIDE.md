# MaxWatch guide

The [README](README.md) has the short version. This guide has the commands, settings and limits in full.

## Installing

In your own terminal:

```bash
claude plugin marketplace add maxme-dev/maxme
claude plugin install maxwatch@maxme
```

This is the MAXME marketplace. It also offers [MaxKeep](https://github.com/maxme-dev/maxkeep), which gives Claude only the rules you approve and blocks risky commands. Each plugin works without the other.

Installed before, as MAXME Watch? Type `/plugin marketplace update maxme` in Claude Code, then `/reload-plugins`. The first line may say that plugins failed to update, because it looks for the old name. The second loads MaxWatch. If you skip it, the first session after an update can run without the plugin. The commands then start with `/maxwatch:`, and the old ones stop working. Your settings and history stay in `~/.maxme-watch`. Your next check lists `maxwatch` as a new plugin, because to Claude Code it is one.

Installed as `maxme-watch@maxme-watch`? Keep that marketplace, and use its name, `maxme-watch`, in the first line. It still gets every new version. You don't need both, and with both, Claude Code runs the hooks of only one.

That covers every project. To use it in one project only, run the second line in that project's folder with `--scope local`. It needs Claude Code, Node 20 or later, and git. The automatic tests run on Linux and macOS. Windows is untested.

Then restart Claude Code. In its first reply, Claude offers to run the first check. It does so in at most three sessions. You can also type `/maxwatch:check` yourself.

### The first check

1. **Your projects.** Claude suggests up to four projects you used Claude Code in, the current one first. The list comes from Claude Code's own settings; MaxWatch doesn't search your computer. You choose, or name another folder. Nothing is added without your answer.
2. **The check.** It changes nothing and records what you have now as the starting point.
3. **The first result.** At most three problems, one of each kind in a project. Everything else is in the full report. If something could not be checked, it says so.
4. **A first fix, if MaxWatch can make one.** You type `/maxwatch:fix` and its number. That needs GitHub's command-line tool, `gh`, signed in as you, and MaxWatch says so before it starts. That sign-in reaches all your repositories. MaxWatch only touches the projects you add. Without it, the fix stays on your computer.
5. **The daily check,** if you want it.

It runs in Claude Code on your computer. In claude.ai chat it can't see your setup.

## What it checks

The [README](https://github.com/maxme-dev/maxwatch#what-it-checks) has the full table.

### Where it reads your projects

If a project has an origin on github.com, Watch reads the main branch there, the one GitHub calls the default branch. It keeps a copy of its own and brings it up to date before each check. Your folder stays as it is: Watch doesn't fetch, pull or change branches in it. The end of the report says for each project what was read, for example "GitHub main at 1a2b3c4".

| | Read from |
| --- | --- |
| A project on GitHub | Its main branch there. For a folder inside a repository, that folder |
| A folder that isn't in git but holds several projects | Each project from its own GitHub, everything else from your computer. A second clone of the same project is read once |
| A project inside another project's folder, with its own git | Your computer |
| A project without an origin on GitHub, or not in git | Your computer |
| Files you haven't committed or pushed | Your computer, but only to look for keys and for `.env` files that git would take along |
| Plugins, hooks, MCP servers, tasks and settings that run on your computer, chats and command history | Your computer |

If GitHub can't be reached, Watch uses its last copy for up to two weeks, and says from which day. After that, or without one, it reads the folder on your computer and lists the project under "Could not check". Then nothing in that project counts as fixed or as new in the history.

Merged isn't always live. Watch doesn't know which commit your website runs. If your site is built from another branch than the default one, a fix counts before it reaches the site.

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

## Commands

| In Claude Code | What it does |
| --- | --- |
| `/maxwatch:check` | Looks everything up and explains what needs you. Add a folder to start watching a project |
| `/maxwatch:approve 1 3` | Asks you in a form about findings 1 and 3. Without numbers, about everything that waits for approval |
| `/maxwatch:stop` | Turns off the daily check, or stops watching a project, website, cloud account, changelog or tool |
| `/maxwatch:fix 2` | Prepares a fix for finding 2, tests it and opens a pull request. Never merges |
| `/maxwatch:approve log <owner/name>` | Turns on the [private log](#the-private-log) on GitHub |
| `/maxwatch:approve auto` | Turns on [automatic pull requests](#automatic-pull-requests) for one project |

### Fix a finding

`/maxwatch:fix 2` works in a separate copy of the project, so your own folder and unfinished work stay as they are.

1. It starts from the newest version on your git server, on a new branch such as `watch/lodash-4.17.21`. If the problem is already solved there, it says so and stops.
2. It runs the project's own tests, lint and build, to learn what works before the change.
3. It makes the change. Small updates to vulnerable packages, fixed versions for GitHub Actions and a waiting time for packages happen by themselves. For anything else, Claude shows you the plan first and waits for your yes.
4. It takes the first fixed version that is not withdrawn and has no known vulnerability of its own. It looks up every new package version before installing it, then runs the same checks again.
5. It opens a pull request with the results. If something worked before and doesn't now, it opens none.

| Finding | What happens |
| --- | --- |
| Vulnerable package, small update | Done by itself with npm, pnpm, Yarn 2 or later, Bun, uv, Poetry, or versions pinned in `requirements.txt` |
| Major update, Yarn 1, or a package that others hold back | Plan first, then a draft pull request |
| AI model, API change, website protections | Plan first, then a draft pull request |
| New code on a website | You say whether you added it. If not, it was probably a break-in, and Claude helps you find how |
| Secret key on a website | You make a new key and switch the old one off. Claude helps you move the call to the server |
| Public file on a website | You take it offline and replace the keys in it. A fix only stops it from being published again |
| API address with no check | You say who may call it. Then the same as login code |
| Database rules | You say who may see and change each table. Then a plan and a draft with a new migration or rule. Claude never runs it against the live database |
| Secret in a setting that visitors get, or a `.env` file in git | You make a new key and switch the old one off. Then the same as login code |
| Access from other websites, text shown as code, records opened by ID | You say who should have access. Then the same as login code |
| Outside GitHub Action without a fixed version | Done by itself. Watch asks the action's repository which commit the version stands for now, and writes that in. It leaves actions that follow a branch, because which version you want is your choice |
| Other GitHub Actions problems | Plan first, then a draft. If a stranger could use it, the same as login code |
| Waiting time for packages | Done by itself for one project: a wait of one day in its own settings, for everyone who works on it. For all your projects at once, use the line for your own settings that the finding names |
| Cloud account setting | Nothing. Change it in your account, or in a database migration |
| Login code | Plan first, then a draft. In a public project it stays on your computer, so nobody sees the problem before it is fixed |
| Key left on your computer | Nothing, because it isn't in a project. You make a new key, switch the old one off and clear the place the finding names |
| Key in the code | You make a new key and switch off the old one. Then the same as login code |

- The pull request is a draft unless Watch made the change itself, the project's tests passed and every other check did too
- In a public project, the commit uses your GitHub no-reply address, unless the project's history already shows your usual one
- It never merges, deploys, pushes to your main branch or replaces a key
- It leaves out scripts that look like they deploy, publish or change a database, and says which. It goes by their text, so a script that hides this can still run
- The checks run your project's code and its packages on your computer, as they do when you run them yourself
- It needs a project in git. Pull requests need GitHub and its `gh` tool, signed in. Without them, the fix stays on the branch
- A fix starts only when you type the command, except in projects where you turn on automatic pull requests

For GitHub Actions, your `gh` sign-in needs the right to change workflows, or GitHub refuses the branch. `gh auth refresh -s workflow` adds it.

### How the fixes do

`node <path>/watch.mjs results` counts the pull requests Watch opened, for each kind of fix: how many you merged or closed, how long that took, and whether the problem stayed away. A kind of fix meets its goal when at least 10 of its pull requests are finished, 8 in 10 were merged as Watch wrote them and no problem came back. The numbers stay on your computer. It asks GitHub how each pull request ended.

### Automatic pull requests

Off until you turn them on for a project, with `/maxwatch:approve auto`. A form asks which one. Claude can't turn them on for you. `/maxwatch:stop` turns them off.

After the daily check, Watch then takes the small package updates of that project that fix a known vulnerability, tests them together in its own copy, and opens one pull request. You merge it, or close it. To do it right after a check of your own, ask Claude to "run Watch's automatic pull requests".

- It starts when at least one of them has a score of 60 or more. The others in the project come along
- It leaves out major updates, malicious packages, findings marked "Less certain", and packages you are fixing with `/maxwatch:fix`. The pull request names the important ones it left out
- It only installs versions that are at least a day old, because most stolen packages are found within hours. A newer one waits
- If something that worked before breaks, it opens nothing, throws its copy away and says so in the report
- It waits while an open pull request, from anyone, changes the same lock file, and the report links to it
- The project has to be a git repository with its origin on github.com. The form lists the ones that aren't
- One pull request at a time for each project. It doesn't try the same finding twice, so if you close a pull request, it stays closed
- It runs the project's code and its packages on your computer while you may be doing something else. Turn it on only for projects you trust to run by themselves
- Everything under "Fix a finding" applies too: your own folder isn't touched, and it never merges, deploys or replaces a key
- If a merge puts your site live by itself, look at the preview first

### Add a website

Ask Claude to "watch acme.com with Watch", or run this in a terminal, with the path of the installed plugin:

```bash
node <path>/watch.mjs site add acme.com
```

Each check then does four things, without signing in. Only add sites you run.

- **Protections:** reads what the home page tells browsers.
- **Unknown code:** reads the home page and up to 19 more, from its links and the sitemap, and lists where they load code from. The first check shows you that list, because Watch can't tell whether it is safe. After that you hear only about a new place. Accept it with `/maxwatch:approve` if you added it.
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
- Remove an account with `/maxwatch:stop`

### Add a vendor or a tool

Ask Claude to do it, or use a terminal and the path of the installed plugin:

```bash
node <path>/watch.mjs vendor add Stripe <address of its changelog> --package stripe --host api.stripe.com
node <path>/watch.mjs tool add terraform github:hashicorp/terraform
```

A changelog has to be RSS, Atom or Markdown with dated entries. Watch reads it once before adding it, and says so if it can't. Without `--package` or `--host`, it counts for every project. A tool's versions can come from `npm:`, `pypi:` or `github:`.

### Turn off automatic plugin updates

To approve updates before they arrive, turn auto-update off for each marketplace: `/plugin`, Marketplaces. While it is on, Watch can only tell you afterwards.

## The score

Every finding about your projects, websites, accounts and computer gets a score from 0 to 100. It says **how soon to look**, not how likely an attack is. The report always gives the reasons.

| Level | Score | When to look |
| --- | --- | --- |
| Critical | 80 to 100 | Now |
| High | 60 to 79 | This week |
| Medium | 30 to 59 | With the next update |
| Low | Under 30 | When you have time |

This is Watch's own level for your projects. It can differ from the severity that was published for a package, because Watch also looks at how you use it.

A vulnerable package starts from its published severity: critical 70, high 50, moderate 30, low 10. Without a published severity it starts from 50. Then:

| What Watch knows | Change |
| --- | --- |
| Your project lists the package itself | +10 |
| Another package brings it in | −10 |
| The project's folder is named like a website you added, such as `acme.com` or `acme` | +10 |
| Only development needs it, according to `package-lock.json` | −30 |
| It is on the US government's [list of problems attackers already use](https://github.com/cisagov/kev-data) | At least 90 |
| The package itself is malicious | 100 |

Other findings start from a fixed value. For example, a secret key on a website is 95, a key in the code of a public project 90, of a private one 60, a login that is easy to fake 70, an AI model that is already shut down 60, a table that strangers may be able to change 75, a secret in a setting that visitors get 80, and a place that puts text into a page as code 40. These numbers are our own choice, not a standard.

What could not be checked gets no score, and neither do new or changed parts of your Claude setup. Those wait for your approval.

### The report as a page

Each check you run also saves the report as `~/.maxme-watch/report.html`. It is grouped by project, and says for each finding what to do and who does it. Its font and logo are inside the file, so it loads nothing from the internet, and only your user account can read it. Ask Claude to "open the Watch report", or run `node <path>/watch.mjs report --open`.

Each finding has a label with its level and score: red for Critical, amber for High, gray for Medium and Low. The type of problem is next to it in words:

| Type | What it covers |
| --- | --- |
| Vulnerable package | Packages with a known vulnerability, or reported as malicious |
| Exposed key or file | Keys in code, in a `.env` file that git shares, on a website or left on your computer, and files that should not be public |
| Risky code | Logins that are easy to fake, open API addresses, open database rules, access for any website, text shown as code, records opened by ID, unsafe GitHub Actions |
| Website or cloud | Missing protections, unknown code on a website, Supabase and Vercel settings |
| Old or changing | Retiring AI models, API changes, deprecated packages and tools, major versions behind |
| Claude and tools | Plugins, skills, MCP servers, hooks and command-line tools |

What could not be checked has neither.

## The private log

Watch remembers what each check found, and what is gone since. This stays on your computer. `log show` prints it, by project. If you want, Watch also keeps a page on GitHub with overall numbers: what was found, fixed and is still open, for each category of problem, by level and by month.

1. Create an empty private repository on GitHub, without a README.
2. Type `/maxwatch:approve log <owner/name>`. A form asks you to confirm. Claude can't turn it on for you.

After each check, also the daily one, Watch brings the page up to date. It starts with the total numbers of found, fixed and open problems. Below them is when it was last updated: the time of the last check, in the time zone of the computer that wrote the page. Then come the tables by category, by level and by month. Without a new check or a new number, nothing is written. If writing it fails, the next report says so, and a later session tries again. It uses GitHub's `gh` tool with your sign-in. `/maxwatch:stop` turns it off, and what is on GitHub stays there.

- It asks GitHub before every update whether the repository is private, and writes nothing if it isn't. The numbers include problems that aren't fixed yet
- It holds numbers, months, the day the history started, and the time of the last check with its time zone. No names of projects, packages, files, websites, accounts or computers, no versions, no links, and no words from a finding. The page and the file behind it are the same in this
- "Found" is everything Watch saw in the projects it still watches, the first check included. Each problem is now open, fixed or unclear. One that came back counts once
- What a person said is no problem is in none of the numbers. One line on the page says how many that are. If something about one changes, it counts again. What you hide for 14 days still counts as open
- To see what is behind the numbers, run `node <path>/watch.mjs log show` on your computer. It lists what is open and fixed in each project, with the pull requests
- To put more than one computer in one log, turn it on for each of them with the same repository. A project that is on both counts twice, because nothing in the log says that it is the same one
- Each computer has its own file there, with a name made at random. If you delete `~/.maxme-watch`, delete that file too, or its numbers keep counting
- Before 0.18.0, the log named projects, packages and the computer. Watch replaces the page and deletes this computer's old file the first time it writes, but git keeps old versions. To get rid of them, make a new empty private repository, turn the log on for it, and delete the old one
- "Fixed" means that the vulnerable version is gone from the project, or that the same check found nothing this time. A check that failed doesn't count, and neither does a warning that was taken back. What came back is open again
- A fix counts once it is on the project's main branch on GitHub. You don't have to pull it. For a project that isn't on GitHub, it counts once it is in the folder on your computer
- When Watch starts to read a project from another place, a vulnerable package counts as fixed only if the old version was on the main branch before. Other problems that are gone then count as unclear, not as fixed
- A new version of Watch can look for other things. So when a problem in your code is gone after an update, Watch looks at what the project was on GitHub at up to five earlier checks. If today's rules find the problem there, it was fixed. If not, it is unclear. For websites, cloud accounts and projects that aren't on GitHub it can't look back, so there it stays unclear
- It starts with the last report from before the update to 0.14.0. Watch has no record of anything older
- Updates, changes to your Claude setup and findings only worth knowing are left out

`node <path>/watch.mjs totals` prints what was found and fixed, as numbers only. It leaves out names and everything that is still open, so you can share it. With `--into README.md`, it goes between the lines `<!-- watch totals start -->` and `<!-- watch totals end -->` of that file. It changes the file only, and sends nothing.

## How you get notified

Watch has no server, so it sends no email or push message. There are four ways to hear from it:

**1. At the start of a Claude Code session, automatically.** One line appears when:

- a plugin, skill, MCP server, hook or file that runs by itself changed since you last accepted it, with a count of those that gained new powers
- the last check found a remote MCP server with changed tools, or a security finding, that is still open
- the last full check was over a week ago

Before your first check, the line says so instead, and Claude also offers to run it. After three sessions it stops.

When there is nothing to say, it stays silent. This line comes from files on your computer; showing it sends nothing.

```text
MaxWatch: 2 things changed since you last accepted your setup, 1 with new powers: plugin example@tools. Run /maxwatch:check.
```

**2. Once a day, if you turn it on.** New releases, retired models, changed remote tools, new vulnerabilities, keys in code, unchecked logins, new code, keys or public files on your websites and cloud settings are only found by a full check. `/maxwatch:check` runs one; to have it run by itself, ask Claude to "turn on Watch's daily check", or run this in a terminal, with the path of the installed plugin:

```bash
node <path>/watch.mjs daily on
```

The first Claude Code session you open each day then runs the check in the background. If it finds something new, Claude hears how many things with your next message, and the next session you start shows a line naming them. Each is mentioned once. Run `/maxwatch:check` for the full report and explanations.

With the daily check on, Watch also notices fixes. At the start of a session it asks GitHub, in the background, whether a project with open problems changed since the last check. If one did, it runs a full check and updates the history, and the private log if you use it. Between two such checks are at least five minutes. What this can't see until the next daily check: changes in folders that aren't on GitHub, on websites and in cloud accounts. While no session starts, nothing is checked.

- A day without a Claude Code session has no check. If the session closes or you're offline, a later session tries again, at most once an hour
- It only looks, except in projects where you turned on [automatic pull requests](#automatic-pull-requests). It uses no AI, and it leaves your last report alone, so the numbers you approve by don't move
- It sends the same things as a check you run yourself, and for automatic pull requests the same as a fix
- `/maxwatch:stop` turns it off

**3. On a schedule, if you set one up.** For a full written report with no session open, ask Claude in a local session of the Claude desktop app:

> Every Monday at 9:10, run /maxwatch:check in this folder and start your answer with the most urgent finding.

Make it a local task, because a cloud task can't see your Claude setup. It runs while the app is open and the computer is awake. The report is in that run's session, under Scheduled. The desktop app can show a system notification when a session finishes; allow notifications for Claude in your computer's settings. Click **Run now** once first, so you can approve the command it needs.

**4. When you ask.** Run `/maxwatch:check` at any time.

To quiet it: hide a finding with `/maxwatch:approve` and its number, or use `exclude <folder>` to switch off the session line in one folder. What you say isn't a problem comes back if something about it changes.

## What isn't a problem

Some findings are harmless in your project. MaxWatch never decides that by itself. There are two ways to say it:

- **In the form.** Type `/maxwatch:approve <number>`, choose "Choose one by one", then "Not a problem: hide until it changes". MaxWatch remembers each place in your files. It shows the finding again if there is a new place, or if the code at a place changes. A vulnerable package comes back if another project uses it too, or if more becomes known about it. If a line only moves, or one place goes away, it stays hidden
- **In the project**, for things that are there on purpose, such as test cases. Put a file named `.maxwatch.json` in its top folder. For a project on GitHub, the one on the main branch counts:

```json
{
  "not_a_problem": [
    { "what": "html:note", "file": "src/article.tsx", "places": 1, "why": "Only our own text is shown here" }
  ]
}
```

`what` is the kind of finding and its name, such as `html:note`, `cross:open`, `front:<setting>` or `model:<name>`: the `id` in `list --json`, without the project's folder. `places` is how many there may be in that file, and 1 if you leave it out. A reason is needed. Another file, one place more, or an entry that can't be read, and the finding is shown. The list only counts places, so it doesn't notice when the code at a listed place changes: use the form for that. It works for findings in your own code and for AI models, but not for `.env` files or for keys that MaxWatch is sure about.

Everyone who can change your main branch can change this file, so look at changes to it as you would at code. The report lists everything that is left out, with the reason, under "Left out, because a person said it is no problem".

## How approval works

Type `/maxwatch:approve`. A form lists what waits, with one choice for each kind: accept all of them, choose one by one, or decide later. Scripts that need a look first are a kind of their own, and so are new hooks, scripts and permissions. The first kind, and very new versions, are never accepted together. "Choose one by one" shows everything about each finding, where you can also say that it isn't a problem, or hide it for 14 days. Nothing is chosen beforehand. The form comes from the plugin and your answer goes straight back to it, so Claude takes no part in the choice. Afterwards Claude gets the outcome, such as what was accepted or hidden, and passes it on to you. If the outcome is very long, Claude Code shows it to you directly.

The terminal version of Claude Code cuts off long forms, so there you get a line to paste in a terminal instead. The terminal commands `approve`, `ignore` and `snooze` still work, and refuse to run inside Claude Code.

Before installing, Watch downloads the update again and stops if it is not the exact content you reviewed. Afterwards it compares the installed files with it.

This stops accidents and an over-eager agent. It is not a sandbox: a program already running as you could get around it.

## What it doesn't do

- See connectors you added on claude.ai, or the tools of MCP servers that need a sign-in. The report names those servers
- Check command-line tools it doesn't know. Add them yourself
- Tell whether what you had on the first run was safe. It records that as the starting point
- Tell whether a script is harmful. It looks for known patterns in plugins and skills, so a script that hides well gets through, and an empty list doesn't mean safe. It doesn't read `node_modules`, instructions written for Claude, or scripts that a hook of your own starts
- Follow every file an AI tool reads. It looks in the main folder of a project, not in folders below it. It doesn't report changes to `CLAUDE.md` or `AGENTS.md`, or a reworded skill in a project, because those change all the time
- Check your unfinished work for anything but keys. On GitHub projects, a problem in your own branch shows up after you merge it
- Know whether a merged fix is live
- Decide whether a fix is right. It shows what your tests say. Read the pull request before you merge
- Prove that an API change is safe for you. It looks for the names an entry mentions, so it misses changes described only in words, and calls built from variables
- Replace a security review. The checks of your own code look for known patterns, so they can miss a problem or report one that isn't there. A finding marked "Less certain" needs a look at the code
- Find every key on your computer. It reads the places that the [README](https://github.com/maxme-dev/maxwatch#what-it-checks) names, not the whole disk, and leaves out login files such as `.npmrc` and saved sign-ins, which hold keys on purpose. In history and chats it only knows keys with a shape of their own, and leaves out test keys and Google API keys. It can't tell whether a key still works or was made up, and it deletes nothing
- See your live database. It plays the Supabase migrations and Firebase rules in the project from first to last. What someone changed in the dashboard isn't in them. It covers tables, not storage buckets, database functions or views, and it can't tell whether a table is open on purpose
- Follow a value through your code. Text shown as code and records opened by ID are therefore notes to read, not alarms. A cleaner used anywhere in the file is taken as a good sign
- Search git history for old keys, or tell whether a key still works
- Test a website for holes. It reads up to 20 pages and asks for a fixed list of file names, so it misses other pages and other names
- Find every key on a website. It reads the scripts that the pages name, on the site's own address, and knows the common kinds of key. It misses scripts that load later, and never tries a key to see if it works
- See all code on a website. It misses code that other code adds later, a changed file on your own address or at a place you already accepted, and code that is shown only to some visitors
- Call your API. It reads the code, and only for Next.js and Supabase functions. It leaves out addresses that only read data, and ones named like a login, sign-up, contact form or checkout
- Judge your cloud by itself. It passes on what Supabase and Vercel report, and knows no other cloud
- Read changelogs that exist only as a web page
- Hold updates for plugins synced from claude.ai, or compare npm and archive plugin sources. It says so when it can't

## Develop

```bash
npm install
npm run lint && npm test && npm run build
```

`plugin/watch.mjs` is the built file that Claude Code runs. Rebuild it after every change in `src/`, and raise the version in `plugin/.claude-plugin/plugin.json` or the installed copy won't update.
