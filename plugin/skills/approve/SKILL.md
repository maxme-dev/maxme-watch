---
name: approve
description: Approve or hide Watch findings in a form, or with "auto", let Watch open pull requests by itself in one project
argument-hint: "[finding numbers, or auto]"
disable-model-invocation: true
---

The user wants to approve these findings from the last check: $ARGUMENTS

The form for it didn't open. Only a person may approve, so don't run it. Reply with only this: they can paste this line in their own terminal, and it shows each item and asks before doing anything. If no numbers are given, ask which ones.

```bash
node "${CLAUDE_PLUGIN_ROOT}/watch.mjs" approve <the numbers>
```

If the arguments are `auto`, the line is `node "${CLAUDE_PLUGIN_ROOT}/watch.mjs" fix auto on <folder>` instead: it lets Watch open pull requests by itself in that project.

To hide one instead, use `ignore <number>` or `snooze <number> <days>` in place of `approve`.
