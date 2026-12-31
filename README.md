# agent-harness-3d

Run real Claude Code sessions as workers in an office. Each worker is a full session with its own git tree.
Today the office is a plain browser page with the real terminal in it. The 3D room comes next.

## Use

    npm install
    npm start          # prints a link to open

Hire a worker with the form, or from a shell with `node bin/office.js spawn "<prompt>"`. Inside a worker in this
project, `/hire <task>` does the same. Claude is not told about it until you type it.

Closing the page or stopping the server does not end any worker.

## Trees

Every hire in a git project starts in `.claude/worktrees/<name>`, branched from the default branch on GitHub.
Local commits and uncommitted files are not in it. There is no cleanup command to run:

- Firing a worker removes the tree it was hired into and the one it is in. A tree with unsaved work is kept and
  shown in the list. If it moved through more than two trees, the ones in between stay.
- A kept tree is checked every five minutes, and goes once its work is pushed or its pull request is merged.
- A worker never leaves by itself, even after its pull request is merged. It stays until you fire it.

## Layout

| Path | What it holds |
|---|---|
| `bin/office.js` | The `office` command |
| `src/core/` | Hiring, firing, trimming and the ledger. No dependencies |
| `src/core/claude.js` | The only file that runs the Claude CLI |
| `src/server/` | The local web server and terminal connections |
| `src/web/` | The browser page |
| `test/` | Quick tests with a fake CLI. `test/e2e/` uses real sessions |

The ledger is in `~/.local/state/agent-office/`. It records who hired whom, which Claude does not.

## Test

    npm test
    npm run test:e2e   # headless; starts four small Haiku sessions, and needs this repo to be trusted by Claude
