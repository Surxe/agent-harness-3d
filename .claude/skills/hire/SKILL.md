---
name: hire
description: Start another full Claude Code session as a worker in its own tree.
disable-model-invocation: true
---

The user asked for a new worker. Run this from the repository root, with a prompt that stands on its own,
because the new worker sees nothing from this conversation:

    node bin/office.js spawn "<prompt>"

Add `--model <name>` or `--project <path>` only if the user asked for one. Then report the worker's name.

Task: $ARGUMENTS
