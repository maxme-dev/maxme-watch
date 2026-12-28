---
name: approve
description: Get the terminal command to approve Watch findings
argument-hint: "<finding numbers>"
disable-model-invocation: true
---

The user wants to approve these findings from the last check: $ARGUMENTS

Approving needs a person at a terminal, so don't run it. Reply with only this: they can paste this line in their own terminal, and it shows each item and asks before doing anything. If no numbers are given, ask which ones.

```bash
node "${CLAUDE_PLUGIN_ROOT}/watch.mjs" approve <the numbers>
```

To hide one instead, use `ignore <number>` or `snooze <number> <days>` in place of `approve`.
