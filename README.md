# agent-harness-3d

Run real Claude Code sessions as workers in a 3D office. Each worker is a full session with its own git tree, sits at
a desk, and shows its real terminal on its monitor. The room grows as you hire.

## Use

It runs on Linux and needs Node 22, git and Claude Code, signed in. [Cleaning up trees](#trees) and [merges](#after-a-merge) also need `gh`, signed in.

    npm install
    npm start          # prints a link to open

Or `node bin/office.js up` starts it in the background, unless it is already running, and prints the link. That is
what a desktop icon should run. To stop it, press Close office at the bottom left of the page, or run `node bin/office.js down`. `--help` lists every command. Its log is in `~/.local/state/agent-office/`.

A worker goes by the title Claude gives its session, the same one `/resume` shows, with a short name like boris beside it. The
short name belongs to the office: it is also the name of the worker's tree. Until Claude has written a title, it stands alone.

Pick a project and press Hire, then tell the worker what to do in its terminal. To hire one with a task already
set, or on another model, use a shell: `node bin/office.js hire "<prompt>"`.

To start from [todos](#todos), press Todos (or T), tick one or more, and press Hire.

Every worker here can hire too, in any project: tell it to hire a worker (or coworker), or type `/office:hire <task>`. It is told to do so only
when you ask. Hiring gives you another full session with its own desk; a subagent is only a helper inside the worker's own session.
Workers also have the `office` command:

| Command | What it does |
|---|---|
| `office hire "<prompt>"` | Hires a worker. The older `office spawn` still works |
| `office hire --base <branch> "<prompt>"` | The new tree starts from that branch, for work that builds on an open pull request |
| `office hire - < file` | Takes a long prompt from stdin |
| `office hire --todo t-0279` | Starts from an open todo. Repeat it for more, and add a prompt if you like |
| `office trim --dry-run` | Which trees would go to the trash, here and on the server |
| `office merged` | Finish up after merged pull requests. See [After a merge](#after-a-merge) |
| `office rehire` | Who can be [brought back](#bringing-a-worker-back). With an id or a short name, bring that one back |
| `office context` | How many tokens the session running it has used |

| Key | In the room |
|---|---|
| Tab, Shift+Tab | Next desk, previous desk |
| N | Next worker waiting for you |
| O | See the whole room |
| Enter | Open the worker's terminal |
| H, T | Hire, hire from todos |
| R | Bring back a fired or failed worker |
| 1, 2, 3 | Take the dart gun, pistol or shotgun |
| F | Shoot the worker in front of you |
| M | Motion: smooth, fast or instant |
| ? | Show or hide the keys, bottom left |

With a terminal open every key goes to Claude, except Ctrl+Shift+Left/Right (swap worker), Down (next one waiting)
and Up (close the terminal).

Closing the page or the office does not end any worker. See [Restarts](#restarts). Without 3D graphics, or with `?flat` in the
address, the page shows the terminal alone.

## The three guns

F and the button at the top right use the gun in your hand. You start with the pistol.

| Gun | What it does |
|---|---|
| 1, dart | Interrupts what the worker is doing, like Escape in its terminal. It stays at its desk and waits for you |
| 2, pistol | Ends the session. [Trees](#trees) with unsaved work are kept. It asks first if the worker is busy |
| 3, shotgun | Ends the session and discards its trees, unsaved work included. It always lists what will be lost and asks |

The shotgun takes only the trees it listed: the one the worker was hired into and the one it is in. One that another session uses, or that is
locked on purpose, still stays.

Discarded trees also go to the [trash](#trees) for 14 days. Files are in `tree/` there. To get back commits that were nowhere else, run
`git fetch <folder in the trash>/commits.bundle HEAD` in the repo. A submodule's own git data is in `modules/`.

## Bringing a worker back

Press Rehire at the bottom left (or R) to see who failed or was fired, by title, and pick one. It returns with its name and its
conversation, and waits for you to say something.

- It gets its last tree back, on the branch it had, if that branch is on GitHub and not merged. Otherwise it starts in a new tree. If its
  tree was kept when it was fired, it is back in that one. What the shotgun discarded stays in the [trash](#trees).
- After `/clear`, it is the later conversation that comes back.
- A conversation never has two workers. If it is still open somewhere, in a terminal for example, the list says in which process, and the worker
  cannot come back until that is closed.
- Claude deletes conversations after about 30 days. Those, and workers who were never told anything, are not listed.

Workers on a [server](#workers-on-a-server) come back there.

## Settings

Settings are per machine, in `~/.config/agent-office/config.json`. All are optional. Changes count within seconds, without a restart:

    { "project": "/path/to/start/in", "projectsDir": "/path/to/your/repos" }

| Setting | What it does | Without it |
|---|---|---|
| `project` | Where workers start by default | This repo |
| `projectsDir` | Its repos are listed in the form, and their [trees](#trees) cleaned up | The folder this repo is in |
| `trash` | Where removed trees go. It must be on the same disk as the repos | `.office-trash` in `projectsDir` |
| `sweep` | `true` removes merged trees every hour | Only `office trim` does |
| `todo` | The command for [todos](#todos) | No todos |
| `merged` | `true` finishes up [after a merge](#after-a-merge) | Merges are only shown |
| `syncBox` | The command that brings other computers up to date after a merge | That step is skipped |
| `server` | A second computer for [workers](#workers-on-a-server) | None |

`OFFICE_PROJECT` and `OFFICE_PROJECTS_DIR` override the first two.

## Restarts

The link stays the same, so an open page reconnects by itself and a bookmark keeps working. To lock out every old
link, delete `~/.local/state/agent-office/token` and restart.

| What stopped | What happens |
|---|---|
| The office | Workers do not notice. The page rejoins, and keys typed in the first five seconds still reach the worker. A hire or a firing under way is finished first |
| The page | Desk, open terminal, overview, unread marks, the chosen project and a trust prompt come back |
| One worker | Claude restarts it and finishes its task. The office stays out of the way |
| The computer, or Claude's background service | When the office next starts, workers that were busy or waiting for an answer are told to carry on. Idle ones only wake up, which uses no tokens |

## Working on the office from inside it

    npm run dev

This is `npm start` (and `office up` always runs this way), plus every change saved in this checkout goes live. Page changes load at a quiet moment, never
while you type. Server changes start next to the running office and replace it once they are ready. Code that does
not start is reported on the page and never replaces code that works. Changes in a worker's own tree are not live;
to try one next to your office, run `npm run dev -- --port 4174` in that tree. It shows the same workers.

## Trees

Every hire in a git project starts in `.claude/worktrees/<name>`, branched from the default branch on GitHub, or from
the branch given with `--base`.
Local commits and uncommitted files are not in it. A folder that is not a git
repo has nothing to branch, so workers hired there share it and get no tree.

- Firing a worker with the pistol removes the tree it was hired into and the one it is in. A tree with unsaved work is kept and
  shown in the list. It is checked every five minutes, and goes once its work is pushed or its pull request is merged.
- Any other tree in a repo's `.claude/worktrees/` goes once its pull request is merged, whoever made it. It stays if it has
  uncommitted files, newer commits, unpushed commits in a submodule, a lock, or anything running in it. Trees elsewhere are
  never touched.
- Removing means moving to `.office-trash` in the projects folder, ignored files included. Each tree is deleted for good
  after 14 days. To bring a file back, copy it out of there.
- A worker never leaves by itself, even after its pull request is merged. It stays until you fire it. Once it has finished and
  nobody has its terminal open, its merged tree goes and it sits in the main checkout. There Claude makes it a new tree before
  it changes anything.

`office trim --dry-run` lists what would go in every repo, here and on the [server](#workers-on-a-server), and why the rest stays. `office trim` does it. To have the office do
it every hour and after each firing, add `"sweep": true` to its [settings](#settings).

## After a merge

The office looks once a minute at every pull request its workers opened, in any repo and also after they were fired. It knows those from
Claude, and on this computer also from the branch of the worker's own tree. A merge
shows on the worker's sign and in the list.

With `"merged": true` in the [settings](#settings) it also asks GitHub for every merged pull request that the account of `gh` opened, in
any repo, also when no worker is known for it. Merges from before you switched this on are left alone. For every merge the office then:

1. Closes the todos named in the pull request, each on a line like `Closes-todo: t-0279`, by running `<todo> done t-0279`.
2. Updates the main checkout, if it is on its default branch, has no uncommitted changes and no commits of its own.
3. Runs `<syncBox> <checkout>`, which brings other computers up to date.

    { "merged": true, "todo": "/path/to/todo", "syncBox": "/path/to/sync-box.sh" }

Without a `todo` or `syncBox` command that step is skipped. Steps 2 and 3 are only for work merged into the default branch. What goes wrong,
including every `STOP:` line of the sync, stays at the top of the page until it works or you dismiss it. It is tried again
every hour, or when you press Try again. `office merged` does all this now, with or without `"merged": true`. Without it, only for
pull requests of workers.

## Workers on a server

Workers can also run on another computer that `ssh` reaches without a password. Add it to the [settings](#settings):

    { "server": { "host": "home-server", "project": "/srv/dev", "projectsDir": "/srv/dev/repos" } }

`host` is a name from your ssh config. `project` is where workers start there by default, and repos in `projectsDir` are listed after
it, under the server's name. In a shell: `office hire --project home-server:/srv/dev/repos/game "<prompt>"`.

- The server needs Claude Code, Node 20 and git. The office is not installed there: to hire or fire, it sends its own code along, runs
  it once and removes it. GitHub is only asked from here.
- The session belongs to Claude's service on the server, so it goes on when the page, the office or the connection stops.
- When the server is out of reach, its workers say so and workers here do not notice. An open terminal joins again by itself.
- Only workers hired from the office are shown, not other sessions there.
- They sit in a room of their own, through the glass door on the left, and wear a headset. Tab goes round both rooms. When the server is out
  of reach, the lights on its racks are out.
- Firing and [cleaning up trees](#trees) work as they do here, with a trash folder on the server. Workers there cannot hire others.

## Todos

Set `"todo": "/path/to/todo"` in the [settings](#settings), the same command that closes them [after a merge](#after-a-merge).
The office runs `<todo> list` for the table of open ones and `<todo> show <id>` for one as JSON, and never changes them here.

The worker's first prompt is what you typed plus the full text of each todo. It is told to put `Closes-todo: <id>` in its pull request
only once it knows the pull request completes that todo. Starting from a todo does not link or close it by itself.

## Layout

| Path | What it holds |
|---|---|
| `bin/office.js` | The `office` command |
| `src/core/` | Hiring, firing, trimming and the ledger. No dependencies |
| `src/core/claude.js` | Runs the Claude CLI on this computer |
| `plugin/` | What every worker is given: the `office` command and `/office:hire` |
| `src/core/trees.js`, `sweep.js`, `trash.js` | Which trees can go, and where they go |
| `src/core/after.js`, `checkout.js` | What follows a merge |
| `src/core/server.js`, `visit.js` | Workers on a server: the ssh side, and what runs there |
| `src/core/todos.js` | Reads todos and writes them into a worker's prompt |
| `src/core/rehire.js` | Brings back fired and failed workers |
| `src/core/recover.js` | Brings workers back after a reboot |
| `src/server/` | The local web server and terminal connections |
| `src/server/interrupt.js`, `pty.js` | The dart, and opening terminals |
| `src/server/dev.js` | Swaps in new code for `npm run dev` |
| `src/room/` | The 3D room. `desks.js` and `travel.js` hold the rules and draw nothing. `server.js` is the server room |
| `src/web/` | The page around it: list, terminal, keys |
| `test/` | Quick tests. `test/page/` drives the page with a fake Claude, `test/e2e/` with the real one |

The ledger is in `~/.local/state/agent-office/`. It records who hired whom, which Claude does not. Next to it are the
link's token, who was running when the office last looked, and terminal sizes.

## Test

Everything runs headless.

    npm test             # rules only
    npm run test:page    # the page in a browser, with a fake Claude and software 3D
    npm run test:e2e     # real sessions, small Haiku ones, here and on the server if it answers. This repo must be trusted by Claude
    npm run test:perf    # frame rate with 20 workers on this machine's GPU

GitHub runs the first two on every pull request. It cannot run `test:e2e`, which needs a signed-in Claude, so run that on your own computer
before a merge: commit, push, then `npm run test:e2e`. It takes about two minutes and puts its result on that commit as the check `e2e`. A new
commit needs a new run. Pull requests that only change documents pass without one. If the server is out of reach or signed out, its checks are
skipped and the result says so.
