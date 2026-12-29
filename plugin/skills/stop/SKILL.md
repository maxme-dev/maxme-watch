---
name: stop
description: Turn off the daily check, or stop watching a project, website, cloud account, changelog or tool
disable-model-invocation: true
---

The user wants Watch to stop checking something. The form for it didn't open. Only a person may do this, so don't run it. Reply with only this: they can run one of these in their own terminal.

```bash
node "${CLAUDE_PLUGIN_ROOT}/watch.mjs" daily off
node "${CLAUDE_PLUGIN_ROOT}/watch.mjs" remove <folder>
node "${CLAUDE_PLUGIN_ROOT}/watch.mjs" log off
```
