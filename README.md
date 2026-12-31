# agent-harness-3d

Run real Claude Code sessions as workers in a 3D office. Each worker is a full session with its own git tree, sits at
a desk, and shows its real terminal on its monitor. The room grows as you hire.

## Use

    npm install
    npm start          # prints a link to open

Hire a worker with the form, or from a shell with `node bin/office.js spawn "<prompt>"`. Inside a worker in this
project, `/hire <task>` does the same. Claude is not told about it until you type it.

| Key | In the room |
|---|---|
| Tab, Shift+Tab | Next desk, previous desk |
| N | Next worker waiting for you |
| O | See the whole room |
| Enter | Open the worker's terminal |
| H, F | Hire, fire |
| M | Motion: smooth, fast or instant |

With a terminal open every key goes to Claude, except Ctrl+Shift+Left/Right (swap worker), Down (next one waiting)
and Up (close the terminal).

Closing the page or stopping the server does not end any worker. Without 3D graphics, or with `?flat` in the
address, the page shows the terminal alone.

## Machine settings

Workers are hired into this repo unless `~/.config/agent-office/config.json` says otherwise:

    { "project": "/path/to/start/in", "projectsDir": "/path/to/your/repos" }

`project` is the default in the form and for `office spawn`. Repos in `projectsDir` are listed after it.
`OFFICE_PROJECT` and `OFFICE_PROJECTS_DIR` override both.

## Trees


Every hire in a git project starts in `.claude/worktrees/<name>`, branched from the default branch on GitHub.
Local commits and uncommitted files are not in it. A folder that is not a git
repo has nothing to branch, so workers hired there share it and get no tree. There is no cleanup command to run:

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
| `src/room/` | The 3D room. `desks.js` and `travel.js` hold the rules and draw nothing |
| `src/web/` | The page around it: list, terminal, keys |
| `test/` | Quick tests. `test/page/` drives the page with a fake Claude, `test/e2e/` with the real one |

The ledger is in `~/.local/state/agent-office/`. It records who hired whom, which Claude does not.

## Test

Everything runs headless.

    npm test             # rules only
    npm run test:page    # the page in a browser, with a fake Claude and software 3D
    npm run test:e2e     # real sessions: four small Haiku ones. This repo must be trusted by Claude
    npm run test:perf    # frame rate with 20 workers on this machine's GPU

GitHub runs the first two on every pull request.
