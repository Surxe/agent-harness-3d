// Finds the trees in a repo's .claude/worktrees, and decides which of them can go without losing anything.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as claude from './claude.js';
import { notMerged } from './merged.js';
import { git, resolveProject } from './projects.js';
import { discard } from './trash.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const within = (dir, root) => dir === root || !!dir?.startsWith(root + path.sep);
const folder = repo => path.join(repo, '.claude/worktrees');
export const homeTree = w => path.join(folder(w.project), w.name);

// Claude only starts trees from the default branch. One that is already there under the worker's name is used as it
// is, so a worker can start from work that is not merged yet. Without --no-track, a plain push would go to the base.
export async function addTree(project, name, base) {
  const known = ref => git(project, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`).then(() => true, () => false);
  const from = (await known(`origin/${base}`)) ? `origin/${base}` : (await known(base)) ? base : null;
  if (!from) throw new Error(`There is no branch ${base} in ${project}`);
  await git(project, 'worktree', 'add', '--quiet', '--no-track', '-b', `worktree-${name}`, path.join(folder(project), name), from); return true;
}
// Undoes addTree after a hire that did not work out. Nobody has been in the tree yet.
export async function dropTree(project, name) {
  await git(project, 'worktree', 'remove', path.join(folder(project), name)).then(() => git(project, 'branch', '-D', `worktree-${name}`)).catch(() => {});
}

// Trees anywhere else were made on purpose, so they are never even looked at.
export async function treesIn(repo) {
  if (!fs.existsSync(folder(repo))) return [];
  return (await git(repo, 'worktree', 'list', '--porcelain')).split('\n\n').map(e => {
    const line = key => e.split('\n').find(l => l === key || l.startsWith(`${key} `))?.slice(key.length + 1) ?? null;
    return { repo, dir: line('worktree'), head: line('HEAD'), branch: line('branch')?.replace('refs/heads/', '') ?? null, lock: line('locked') };
  }).filter(t => within(t.dir, folder(repo)) && fs.existsSync(t.dir));
}
// The tree a folder belongs to, or null if it is not one of ours.
export async function treeAt(dir) {
  if (!dir?.includes('/.claude/worktrees/') || !fs.existsSync(dir)) return null;
  const at = await resolveProject(dir), top = at.git && (await git(dir, 'rev-parse', '--show-toplevel'));
  return at.git ? ((await treesIn(at.path)).find(t => t.dir === top) ?? null) : null;
}

// Claude locks a tree for as long as a session's process runs.
const lockPid = t => Number(t.lock?.match(/^claude session .*\(pid (\d+)/)?.[1]) || null;
// Shells and dev servers sit in a tree without Claude knowing. Only this user's processes can be seen.
function processIn(dir) {
  let pids = []; try { pids = fs.readdirSync('/proc').filter(n => /^\d+$/.test(n)); } catch { /* Not Linux. */ }
  for (const p of pids) try { if (within(fs.readlinkSync(`/proc/${p}/cwd`), dir)) return `${fs.readFileSync(`/proc/${p}/comm`, 'utf8').trim().replace(/^\d+\.\d+\.\d+$/, 'claude')} (process ${p})`; } catch { /* Ended, or someone else's. */ }
  return null;
}
// A submodule's own commits, branches and stash are in git's data for the tree, which goes with it.
async function submoduleWork(dir) {
  const root = path.join(await git(dir, 'rev-parse', '--absolute-git-dir'), 'modules'); if (!fs.existsSync(root)) return false;
  for (const f of fs.readdirSync(root, { recursive: true })) {
    const at = path.join(root, path.dirname(f)); if (path.basename(f) !== 'HEAD' || !fs.existsSync(path.join(at, 'objects'))) continue;
    const stash = await git(root, '--git-dir', at, 'rev-parse', '-q', '--verify', 'refs/stash').catch(() => null);
    if (await git(root, '--git-dir', at, 'rev-list', '-1', 'HEAD', '--branches', ...(stash ? [stash] : []), '--not', '--remotes')) return true;
  }
  return false;
}

// Why a tree has to stay, or null if nothing would be lost. Ignored files do not count: they survive in the trash.
// `leaving` is the worker being fired: its work only has to be pushed, and what it left running does not matter.
export async function whyKept(t, { lookup, leaving = null } = {}) {
  try {
    if ((await treesIn(t.repo)).some(o => o.dir !== t.dir && within(o.dir, t.dir))) return 'another tree is inside it';
    if (within(HERE, t.dir)) return 'this office runs from it';
    const pid = lockPid(t);
    if (t.lock !== null && !(pid && !claude.alive(pid))) return pid ? 'a session is running in it' : `locked${t.lock && `: ${t.lock}`}`;
    if ((await claude.list()).some(s => s.id !== leaving && s.pid && within(s.cwd, t.dir))) return 'another session is using it';
    const other = !leaving && processIn(t.dir); if (other) return `${other} is running in it`;
    if (await git(t.dir, 'status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=none')) return 'uncommitted changes';
    if (await submoduleWork(t.dir)) return 'a submodule has commits that are not pushed';
    if (leaving && !(await git(t.dir, 'rev-list', '-1', 'HEAD', '--not', '--remotes'))) return null;
    const why = await notMerged(t, lookup); return why && leaving ? `commits that are not pushed, and ${why}` : why;
  } catch (e) { return e.message; }
}

// Checks again and moves the tree to the trash. Returns why it stayed, or null once it is gone.
export async function removeTree(dir, options) {
  let t = await treeAt(dir); if (!t) return null;
  // A worker fired right after it was hired can take a moment to end.
  for (let i = 0; options.leaving && i < 100 && lockPid(t) && claude.alive(lockPid(t)); i++) { await new Promise(r => setTimeout(r, 100)); t = (await treeAt(dir)) ?? t; }
  const why = await whyKept(t, options); if (why) return why;
  // A branch whose pull request is still open is only the worker's if Claude or the office made it.
  const dropBranch = !options.leaving || /^worktree-/.test(t.branch) || !(await notMerged(t, options.lookup).catch(() => 'unknown'));
  try { await discard(t, { dropBranch }); return null; } catch (e) { return e.message; }
}
