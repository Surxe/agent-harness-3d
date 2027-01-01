---
name: hire
description: Start another full Claude Code session as a worker in its own tree.
disable-model-invocation: true
---

The user asked for a new worker. It sees nothing from this conversation, so write it a prompt that stands on its
own. Run this from the project it should work in:

    office spawn --project . - <<'PROMPT'
    <prompt>
    PROMPT

Add these only if the user asked for them:

- `--project <path>` to work somewhere else, or `--project <server>:<path>` on the user's server
- `--base <branch>` to start from a branch that is not merged yet. Push it first
- `--todo <id>` to hand it an open todo, such as t-0279. Repeat it for more. Its text is added to the prompt for you
- `--model <name>` or `--permission-mode <mode>`

Then report the worker's name.

Task: $ARGUMENTS
