# Changelog

## 0.22.0

- What a person said is no problem is no longer in the numbers: not in found, fixed, open or the share, in any table. One line on the log page says how many are left out. If one changes later, it counts again. MaxWatch never decides this by itself
- Hiding a finding now remembers each place in your files, and what the code there says. A new place, or a change at an old one, shows it again. Until now, hiding one could also hide a new one of the same kind in the same project. A vulnerable package comes back when another project uses it too
- What you hid in files or packages with an older version is shown once more, because the exact places weren't noted then. Run a check before you hide something, so that the report has them
- The form now says "Not a problem: hide until it changes" and "Hide for 14 days, still open". The second one stays in the numbers as open
- A project can keep its own list of what is there on purpose, such as test cases, in `.maxwatch.json`. Each entry names one kind of finding in one file, with a reason
- The report lists everything that is left out, with who said so and why

## 0.21.0

- A fix now reaches the history and the private log at the next session start after it is merged, not only the next day. With the daily check on, MaxWatch asks GitHub in the background whether a project with open problems changed, and checks again if it did, at most every five minutes. If nothing changed, it downloads nothing
- A fix that came in the same check as a new version of MaxWatch counts as fixed. Until now it was shown as unclear. MaxWatch looks at what the project was at earlier checks: only a problem that today's rules find there, and not now, counts. Older unclear entries are settled the same way once
- If a lookup failed, or GitHub didn't answer, MaxWatch checks the project again in a later session, after an hour at the earliest
- A private log that could not be written is tried again in a later session, not only after the next check
- The log page starts with the total numbers: found, fixed and open. Below them it says when it was last updated, with date, time and time zone. Then come the tables by category, by level and by month
- The time is that of the last check. So the log's repository gets a commit after every check, also when no number changed, and none at the start of a session without one
- The report no longer offers to prepare a fix in a project whose folder isn't in git, where the fix would stop. It says why instead
- Two checks that end at the same time no longer overwrite each other's entries, and an older one can't open a fixed problem again
- A check by an older MaxWatch, still loaded in an open session, no longer stands in for the day's check of the new one
- After a form, such as the one of `/maxwatch:approve`, the outcome now comes as a normal reply from Claude. Before, Claude Code showed it under "A hook blocked your prompt" with a warning sign, which looked like a failure. What you choose in the form still goes around Claude, which gets only the outcome. Passing it on uses a little of your Claude limit

## 0.20.0

- After installing, Claude offers to run your first check, so you don't have to know the command. It does so in at most three sessions
- The first check asks which projects to look after and suggests up to four you used Claude Code in. If you work in a folder that holds up to three projects, it suggests those. Nothing is added without your answer
- The first result is short: at most three problems, the most urgent first, and one fix that MaxWatch can prepare. The full report is still there. It says plainly when something could not be checked. The same reason is given once, and a possible key in a test never takes one of the three places
- `/maxwatch:fix` says before it starts whether it can open a pull request. Until now, a missing or signed-out `gh` stopped it only at the end

## 0.19.0

- MAXME Watch is now MaxWatch. To move over, type `/plugin marketplace update maxme` in Claude Code, then `/reload-plugins`. If you installed it from Watch's own marketplace, the name in the first line is `maxme-watch`
- The commands start with `/maxwatch:`, so `/maxme-watch:check` is now `/maxwatch:check`. The old ones stop working
- Your settings, decisions and history stay in `~/.maxme-watch`. A private log goes on in the same repository
- Your next check lists `maxwatch` as a new plugin, because to Claude Code it is one
- The repository is now `maxme-dev/maxwatch`. The old address forwards to it

## 0.18.0

- The private log on GitHub now holds overall numbers only: what was found, what is open and fixed, by category and level, and by month. No names of projects, packages, files, websites, accounts or computers, no versions and no links
- The page starts with how many problems were found, fixed and are open. A table then shows this for each category of problem, with the share fixed and a line on what the category means
- By month, those from the first check count as found in its month
- `log show` prints what is open and fixed in each project. That list stays on your computer
- The first time it writes, Watch replaces the page and deletes this computer's old file in the repository. Names from before stay in the repository's git history until you clear it. The guide says how
- With more than one computer in one log, a project that is on several of them now counts each time, because Watch can't tell any more that it is the same one

## 0.17.0

- Watch now reads your projects from their main branch on GitHub, where they have one. A fix counts as soon as it is merged, also when the folder on your computer is behind. It keeps a copy of its own in `~/.maxme-watch/projects`, and doesn't fetch into your folder or change anything in it
- It uses the git or `gh` sign-in you already have, and only reads. Nothing of a project runs: no hooks, no filters, no submodules
- Without GitHub, it uses its last copy for up to two weeks, then the folder on your computer. The report says for each project what was read, and why
- Files that only your computer has, such as unfinished work or commits you haven't pushed, are still searched for keys and for `.env` files that git would take along. The other checks of your code don't look at them any more
- A problem never counts as fixed, or as come back, only because Watch reads another place than before

## 0.16.0

- `/maxme-watch:fix` now makes two more changes by itself. For outside GitHub Actions without a fixed version, it writes in the commit that the version stands for, with the version as a comment. For projects that install brand-new package versions, it adds a waiting time of one day to the project's own settings
- Small updates of vulnerable packages now also work with Yarn 2 and later, Bun and Poetry
- It leaves alone what needs your decision, such as an action that follows a branch or a shorter waiting time that somebody set, and says why
- An update that would take a package to its next major version is no longer made by itself
- `results` shows how Watch's pull requests did, for each kind of fix: merged, closed, and whether the problem stayed away. It stays on your computer
- Actions kept in a project's own `.github` folder are now read there too when their folder is named `build`, `dist` or the like
- New for developers: `npm run evals:fixes` tries every fix on small made-up projects with real package managers. See `evals/README.md`

## 0.15.0

- Watch now reads the database rules in your projects, without a sign-in: Supabase tables without row level security, policies that let everyone change rows or read private details, and Firebase rules that let anyone in
- It finds secret keys in settings that a build puts into the pages, such as `NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY`, and `.env` files with keys that git shares or would take along with the next commit
- It finds code that lets any website read answers with a visitor's sign-in
- As notes to read: text put into a page as code with no sign that it is cleaned, and records opened by ID with no sign of an owner check
- These checks come with an evaluation, in `evals`: planted problems that have to be found, and harmless look-alikes that have to stay quiet
- The admin key that comes with every local copy of Supabase is no longer reported as a key in code

## 0.14.1

- The private log counted problems with the same description in one project as one. It now counts each of them
- For a cloud account, the log now says which setting it is

## 0.14.0

- Watch now remembers what it found and when it was fixed, on your computer. Before, each check replaced the last one
- With `/maxme-watch:approve log <owner/name>`, it keeps that as a page in a private GitHub repository of yours: what is open in each project, what was fixed, by which pull request, and how that changes each month. It is off until you turn it on. Claude can't turn it on
- It never writes to a public repository, or over a README that isn't its own. The log never holds a key, or the file where one was found
- More than one computer can write to the same log
- "Fixed" means that Watch could check it. A lookup that failed, a warning that was taken back, or a project you stopped watching doesn't count
- `totals` shows what was found and fixed as numbers only, without names or open problems

## 0.13.0

- Watch can now open pull requests by itself for small package updates that fix a known vulnerability. It is off until you turn it on for a project, with `/maxme-watch:approve auto`. Claude can't turn it on
- After the daily check, it updates them together in its own copy, runs the project's checks before and after, and opens one pull request. If something breaks, it opens nothing and tells you. You merge, always
- It installs no version that is less than a day old
- The report shows what happened last in each of these projects
- The end of every pull request now says that merging may put a site live

## 0.12.0

- Every finding about your projects, websites, accounts and computer now has a score from 0 to 100 and a level: Critical, High, Medium or Low. The report gives the reasons. It says how soon to look, not that something can be attacked. What couldn't be checked has no score
- The report is also saved as a page on your computer, grouped by project, with the recommended fix and who does it. It loads nothing. Open it with `report --open`
- If known vulnerabilities could not be looked up, the report says so above the counts
- Findings of one kind are now sorted by score instead of by name
- A package that attackers already use goes to the top. Watch downloads the US government's public list for this, only when a vulnerable package was found
- For a key in your code, Watch asks GitHub whether the project is public, without your sign-in

## 0.11.0

- Watch now also looks for keys left on your computer, outside your projects: in command history, in Claude Code's saved chats, and in the settings of Claude Code, Cursor, Codex and Gemini. Claude Code saves what you paste and what a command shows, so a key can stay in a chat long after you used it
- You get the kind of key, the file and the line, never the key. Nothing is sent and nothing is deleted
- If you hide such a finding, it stays hidden until a key turns up that you haven't seen
- The first check reads all saved chats, which can take up to two minutes. If that is not enough, the next one goes on where it stopped. Later checks read only what is new
- AWS and xAI keys are now told apart better from file names and made-up values that look like them

## 0.10.1

- The check for a waiting time on new packages now reports a wait of less than a day. Before, one minute was enough to pass
- It reads which packages you exempt. When that is every package, or every one with or without a scope, it says so. Shorter lists are shown under "exceptions to the waiting time", with nothing to fix
- pnpm 11 waits a day by itself, but still installs a newer version when no older one fits. Watch now says so, and that setting `minimumReleaseAge` yourself makes it strict
- It follows which file each tool really reads: pnpm 11 no longer takes this setting from `.npmrc`, and uv ignores `pyproject.toml` next to a `uv.toml`

## 0.10.0

- Watch now names 62 kinds of key instead of 14, in your code and on the websites you added. New are, for example, Google, GitLab, Vercel, Cloudflare, Hugging Face, OpenRouter, Notion, Linear, Shopify, Docker, PyPI and Sentry
- A Google API key is only a note, because many are public on purpose. It tells you what to limit
- In code it also finds a key written without quotes in a YAML file, as a fallback such as `process.env.X || "..."`, or as a password in a web address
- A very large or hostile script on a website can no longer keep the key check busy for minutes
- The new formats were checked against the rules of Betterleaks (MIT). See NOTICE.md

## 0.9.0

- When a plugin or skill changes, Watch now says what its scripts newly do, with file and line. First come the things a harmful update would need: downloading and running code, hiding what runs, reading keys or passwords, making itself start again later, and bringing files that can't be read. Then the ordinary ones, such as a new program it starts
- An update with one of the first kind is never installed or accepted together with others
- It reads the scripts and never runs them. It can miss a script that hides well
- What you accepted before this version has no record of what its scripts did. The next check adds it for everything that hasn't changed. For the rest, the report lists what the changed files do, new or not

## 0.8.0

- Watch now follows files in your projects that run by themselves, for VS Code, Gemini, Cursor, Codex and Claude Code, and skills kept in a project. A worm in June 2026 planted files like these. The first check shows what already runs by itself: look for one you don't know, then accept the list. Your own settings for those tools get the same note
- It also follows Claude settings that start a command, or send Claude's traffic to another address
- It reads your GitHub Actions workflows, and warns when a stranger's pull request, issue or comment could run something next to your keys. Outside actions without a fixed version are one note per project
- It tells you which projects would install a package version in its first hours, and the one setting that changes that
- These three checks read files on your computer. They send nothing
- For websites you added, Watch now looks for secret keys in the pages and in the site's own script files, such as a Stripe live key or a Supabase service role key. It names the kind and the file, never the key, and never tries one. It means up to 150 more requests per site

## 0.7.0

- For websites you added, Watch now also reads up to 20 pages and tells you when they load code from a place they didn't use before, as after a break-in. The first check shows where they load code from today: look for one you don't know, then accept the list.
- It asks those websites for about 40 file names that should never be public, such as `.env`, `.git` and database copies. It never keeps or shows what is in them
- This means more visits per check than the one before. A firewall may take them for an attack, and then the report says what could not be checked. `/maxme-watch:stop` stops watching a website

## 0.6.2

- Approving takes one short form: one list for each kind of finding, with "Accept all" first. Hooks, scripts and permissions have a list of their own. "Choose one by one" shows everything about each finding
- No list is filled in beforehand, so a form that nobody touched can't look like an answer

## 0.6.1

- The form has one choice for the findings in it, so you don't have to change every list. Pick "Leave this one out" for a finding you want to keep out of it. Findings with new hooks, scripts or permissions, and very new versions, are never covered: they need a choice of their own. Nothing is chosen for you
- When you submit without a choice, Watch says so. Before, it said that you might not have seen a form
- If an answer gets lost on the way, Watch reports it instead of skipping it

## 0.6.0

- `cloud add` watches the security settings of a Supabase project or a Vercel team. It is off until you add one, only reads, and uses the vendor's own command-line tool with your sign-in, so Watch never holds a key
- Finds Next.js API routes and Supabase functions that change data, send something or cost money with no sign that the caller is checked. It is a list to read, not an alarm
- A cloud account that can't be read is listed under "Could not check", and the daily check keeps what it knew

## 0.5.2

- New licence: the Sustainable Use License instead of MIT. MAXME Watch stays free to use, also at work, but nobody may sell it. Versions up to 0.5.1 stay under MIT

## 0.5.1

- Approving no longer needs a terminal in the Claude app. `/maxme-watch:approve` asks in a form, up to ten findings at once, and can hide a finding too. The answers never go through Claude
- `/maxme-watch:stop` turns off the daily check, or stops watching a project, website, changelog or tool
- The plugin now has a small server of its own, on your computer, for these forms. The terminal version of Claude Code cuts off long forms, so there you still get a line to paste

## 0.5.0

- `/maxme-watch:fix` now does the work and opens a pull request. It starts from the newest shared version in a separate copy, runs the project's checks before and after, and looks up new package versions before installing them
- Small updates to vulnerable packages need no hand work with npm, pnpm, uv and pinned `requirements.txt` files. Everything else gets a plan you agree to first, and a draft
- It skips a fixed version that is withdrawn or has a vulnerability of its own, and keeps your email address out of public projects
- No pull request if something that worked before is broken. Never a merge, and never a push to the main branch
- Fixes for logins and keys in public projects stay on your computer
- The daily check still only looks

- The README installs Watch from the MAXME marketplace, `maxme-dev/maxme`. Watch's own marketplace stays, so nobody has to change anything

## 0.4.0

- Finds keys, tokens and passwords written in a project's files. Reports the kind, file and line, never the key
- Finds code that reads a login cookie with no sign that its value is checked
- `site add` checks a website of yours for missing browser protections
- Vulnerable packages listed only in sample files, such as an agent skill's examples or test fixtures, are one note per project. A malicious package is always an alarm
- The session line says "security finding" instead of "known security problem", because the new checks can be wrong

## 0.3.0

- `daily on` runs a full check by itself, in the background of the first Claude Code session of each day. It is off until you turn it on, and never changes your setup or your last report
- The session line names what the daily check found, once, including deadlines and updates
- An MCP server with an empty address is reported as not set up, not as insecure

## 0.2.0

- Checks versions of command-line tools, including Claude Code, and when Node stops getting security fixes. `tool add` adds more
- Reads OpenAI's and Anthropic's API changelogs. `vendor add` adds more, from RSS, Atom or Markdown
- Looks for the fields and endpoints a changelog entry names in your code, and shows the file and line
- Notices when a remote MCP server that needs no sign-in adds, removes or rewords a tool
- Says plainly that claude.ai connectors, and servers that need a sign-in, are not checked
- Changelog entries with no match in your code are one item per vendor, not one each
- Accepting a change stops if it changed again after the check
- Finds more retired models, such as names without a number

## 0.1.1

First public version.

- Checks plugins, skills, MCP servers, hooks, AI models, vendor changelogs and packages
- Plugin updates are installed only after approval in a terminal, and only if they match what was reviewed
- Says at session start when something changed, when a known vulnerability is still open, or when a check is overdue
