# Privacy

MAXME Watch runs on your computer. It has no server, no account and no tracking, and we receive nothing.

## What it reads

- Your Claude Code setup: installed plugins, skills, MCP server settings, hooks and marketplaces
- In projects you add: package and lock files, and source files, to find names of retired AI models

## What it sends, only during a full check

| Where | What |
| --- | --- |
| registry.npmjs.org, pypi.org | Names of packages |
| api.osv.dev | Names and versions of packages |
| The git addresses of your plugins and their marketplaces, mostly github.com | A download request, with your own git login where one is needed |
| deprecations.info, or raw.githubusercontent.com if it is down | A download request |
| supabase.com, vercel.com | A download request, only if a project uses them |

These services see your IP address, as with any request, and have their own privacy policies. Packages from another registry in `.npmrc`, and names added with `private`, are not sent.

The check at the start of a session sends nothing.

When you run a check in Claude Code, its report becomes part of that conversation, which Anthropic processes like the rest of it. It can include names of plugins, packages, projects and files.

## What it keeps

Files in `~/.maxme-watch`: your settings, the starting point, your decisions, the last report and downloaded plugin copies. What looks like a key or password in a command or address is hidden before it is saved, but that filter can miss things. Delete the folder at any time to remove everything.

Questions: [open an issue](https://github.com/maxme-dev/maxme-watch/issues).
