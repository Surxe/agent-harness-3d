---
name: hire
description: Hire a worker (a coworker) in the office - a separate, full Claude Code session with its own desk, tree and terminal, which the user talks to directly. Use only when the user says to hire, or asks for a new worker or coworker in the office. Not for subagents - if the user asks for a subagent, or you want to delegate part of your own task, use the Agent tool.
---

The user asked for a new worker. It sees nothing from this conversation, so write it a prompt that stands on its
own. Run this from the project it should work in:

    office hire --project . - <<'PROMPT'
    <prompt>
    PROMPT

Add these only if the user asked for them:

- `--project <path>` to work somewhere else, or `--project <server>:<path>` on the user's server
- `--base <branch>` to start from a branch that is not merged yet. Push it first
- `--todo <id>` to hand it an open todo, such as t-0279. Repeat it for more. Its text is added to the prompt for you
- `--model <name>` or `--permission-mode <mode>`

Then report the worker's name.

Task: $ARGUMENTS
