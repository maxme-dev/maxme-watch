---
name: approve
description: Approve or hide Watch findings in a form, with "auto", let Watch open pull requests by itself in one project, or with "log", keep a private log on GitHub
argument-hint: "[finding numbers, auto, or log owner/name]"
disable-model-invocation: true
---

The user wants to approve these findings from the last check: $ARGUMENTS

The form for it didn't open. Only a person may approve, so don't run it. Reply with only this: they can paste this line in their own terminal, and it shows each item and asks before doing anything. If no numbers are given, ask which ones.

```bash
node "${CLAUDE_PLUGIN_ROOT}/watch.mjs" approve <the numbers>
```

If the arguments are `auto`, the line is `node "${CLAUDE_PLUGIN_ROOT}/watch.mjs" fix auto on <folder>` instead: it lets Watch open pull requests by itself in that project.

If they start with `log`, the line is `node "${CLAUDE_PLUGIN_ROOT}/watch.mjs" log on <owner/name>`: it lets Watch write overall numbers of findings and fixes, without names, to that private repository.

To hide one instead, use `ignore <number>` or `snooze <number> <days>` in place of `approve`.
