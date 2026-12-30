# Privacy

MaxWatch runs on your computer. It has no server, no account and no tracking, and we receive nothing.

## What it reads

- Your Claude Code setup: installed plugins, skills, MCP server settings, hooks and marketplaces
- The list of folders you used Claude Code in, from `~/.claude.json`, and when you last did, only to suggest projects to you before you have added any. It looks inside those folders only for signs of a project, such as `package.json`, and one level down when a folder isn't a project itself, and sends nothing from them
- In projects you add, from their main branch on GitHub if they have one, otherwise from the folder: package and lock files, and source files, to find names of retired AI models, fields and endpoints named in vendor changelogs, keys and passwords left in the code, logins that trust a cookie, API addresses with no sign of a check, GitHub Actions workflows, Supabase migrations, Firebase rules, `.env` files that git doesn't ignore, and code that lets strangers in. Also the settings, hooks, tasks, rules and skills that VS Code, Cursor, Gemini, Codex and Claude Code read from a project, and the waiting time set for its package manager
- In your home folder: the settings of Cursor, Gemini and Codex that start a command or an MCP server, and the waiting time in the settings of your package managers. It reads `~/.npmrc` for this, never uses or saves a sign-in in it, and sends nothing from it
- Also in your home folder, to look for keys: command history (shells, Python, Node, psql and MySQL), Claude Code's saved chats and typed prompts, and the settings of Claude Code, Cursor, Gemini and Codex. It doesn't read files made to hold a sign-in, such as `~/.claude/.credentials.json`, and sends nothing from any of these
- For cloud accounts you add: the security report that `supabase` or `vercel` gives with your sign-in. Watch does not read the sign-in itself
- Command-line tools: it runs the ones it knows, and those you add, with `--version`

## What it sends during a full check

A full check runs when you ask for one, and by itself if you turned that on with `daily on`: once a day, and again when a project with open problems changed on GitHub. It is off to begin with. To see whether one changed, Watch asks github.com at the start of a session for the newest commit of these projects' main branches, with the sign-in you already have. That happens only when the daily check is on, and nothing else is sent outside a full check, a fix or the private log.

| Where | What |
| --- | --- |
| registry.npmjs.org, pypi.org | Names of packages, including those of your command-line tools |
| api.osv.dev | Names and versions of packages |
| The git addresses of your plugins and their marketplaces, mostly github.com | A download request, with your own git login where one is needed |
| github.com, for projects you add that have their origin there | A question about the newest commit of the main branch, and a download request when it is new, with the git or `gh` sign-in you already have. It only reads |
| deprecations.info, or raw.githubusercontent.com if it is down | A download request |
| developers.openai.com, platform.claude.com, supabase.com, vercel.com | A download request for the changelog, only if a project uses that vendor |
| github.com, raw.githubusercontent.com | A download request for the releases of some command-line tools, and for Node's support dates |
| raw.githubusercontent.com | A download request for the US government's list of problems that attackers already use, only when a vulnerable package was found |
| api.github.com | The name of a project on GitHub, only when a key was found in its code, to see whether it is public. Without your sign-in |
| Addresses of changelogs you add | A download request |
| Websites you add | Visits to the home page, up to 19 more pages, the sitemap and up to 150 of the site's own script files, and requests for about 40 file names that should not be public, such as `/.env`. Without signing in. It says it comes from maxwatch. It never contacts the places those pages load code from |
| Supabase or Vercel, only for cloud accounts you add | Their own command-line tool, `supabase` or `vercel`, asks for the security report with your sign-in. Watch asks both tools to turn their usage tracking off |
| Remote MCP servers in your setup that have no key or header | A request for their list of tools. It says it comes from maxwatch. No key is sent, and no tool is called |

## What a fix sends

`/maxwatch:fix` runs only when you type it. In projects where you turn on automatic pull requests, the same happens by itself after the daily check.

| Where | What |
| --- | --- |
| registry.npmjs.org, pypi.org | The name of the package to update |
| api.osv.dev | Names and versions of the package to update and of the new packages, without the private ones |
| Your package manager's registry | What your package manager normally sends to install the project |
| Your project's own git server | A download request. For a pull request, a branch with the change |
| github.com, through your own `gh` | Questions about open pull requests and the files they change, whether an earlier one is still open, questions about whether the project is public and what your no-reply address is, and the pull request: the finding, file names and lines, package versions and the results of your checks |

It also runs your project's install, tests, lint and build. What those send is up to your project.

These services see your IP address, as with any request, and have their own privacy policies. Packages from another registry in `.npmrc`, and names added with `private`, are not sent.

The notice at the start of a session sends nothing.

When you run a check in Claude Code, its report becomes part of that conversation, which Anthropic processes like the rest of it. It can include names of plugins, packages, projects and files. For websites you add, the places their pages load code from, names of files that are public by mistake, and the kind and place of a key found there. For projects with Supabase or Firebase, names of tables and collections that look open. For cloud accounts you add, also names of database tables, Vercel projects and environment variables, never their values. For keys left on your computer, the kind of key, the file, line and date, and in a settings file the name the key was given. The outcome of a form, such as the one of `/maxwatch:approve`, becomes part of the conversation too. It can include names of plugins, packages, projects and files, folders of projects, and the name of the log repository.

## What the private log sends

Only if you turn it on, with `/maxwatch:approve log`. After a check, Watch sends it to github.com through your own `gh`, to the private repository you chose: how many problems are open, fixed or unclear, by category and level, how many were left out because a person said they are no problem, how many were found and fixed in each month, how many were fixed by pull requests that Watch prepared, the day the history started and when the last check was, with the time zone of your computer. If writing it failed, a later session tries again. No names of projects, packages, files, websites, accounts or computers, no versions, no links, never a key or your code. As with any change on GitHub, the commits carry your GitHub name. Versions before 0.18.0 did send names, and they stay in that repository's git history until you delete it. Watch also asks GitHub whether that repository is still private, and whether its pull requests were merged.

## What it keeps

Files in `~/.maxme-watch`: your settings, the starting point (with a list of what your plugins' and skills' scripts do, such as "starts git", but none of their text), your decisions, the last report, also as a page (`report.html`) that only your user account can read, the history of findings and fixes, the last daily check, downloaded plugin copies, and a copy of the main branch of each project you watch that is on GitHub (`projects`), without most pictures, videos and other files that no check reads. Only your user account can read it, and it is removed after the first check in which the project isn't watched any more. For automatic pull requests, what happened last in each project. While a fix is open, also a copy of that project and the logs of its checks. `fix drop` removes both. What looks like a key or password in a command or address is hidden before it is saved, but that filter can miss things. A key found in your code, on your website or elsewhere on your computer is never saved or shown: only its kind and where it is. To tell a new key on your computer from one you have seen, Watch keeps a short code for each, made with a random secret of its own, from which the key can't be worked out. It also keeps a list of the chats and history files it has read, so that it doesn't read them again. What is inside a public file on your website isn't either: only its name and kind. Delete the folder at any time to remove everything.

Questions: [open an issue](https://github.com/maxme-dev/maxwatch/issues).
