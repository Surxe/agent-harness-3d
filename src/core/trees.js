// Finds the trees in a repo's .claude/worktrees, and decides which of them can go without losing anything.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as claude from './claude.js';
import * as ledger from './ledger.js';
import { notMerged, pullRequests } from './merged.js';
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

// Puts back a tree that went when its worker was fired, on the branch it had, for as long as GitHub has that and it is not merged. Returns whether it did.
export async function reopenTree({ repo, dir, branch }, lookup = pullRequests) {
  if (!branch || fs.existsSync(dir)) return false;
  try {
    await git(repo, 'fetch', '--quiet', 'origin', branch);
    const prs = await lookup(repo, branch).catch(() => []); if (prs.some(p => p.state === 'MERGED') && !prs.some(p => p.state === 'OPEN')) return false;
    await git(repo, 'worktree', 'add', '--quiet', dir, branch); return true;
  } catch { return false; } // Gone from GitHub, or another tree has it.
}
// Undoes that, or a tree Claude just made. Its branch stays. Git keeps a tree with anything in it.
export async function closeTree(repo, dir) { await git(repo, 'worktree', 'unlock', dir).catch(() => {}); await git(repo, 'worktree', 'remove', dir).catch(() => {}); }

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
const pids = () => { try { return fs.readdirSync('/proc').filter(n => /^\d+$/.test(n)); } catch { return []; /* Not Linux. */ } };
const parentOf = p => { try { return fs.readFileSync(`/proc/${p}/stat`, 'utf8').match(/^.*\) \S (\d+)/s)[1]; } catch { return null; } };
const isUnder = (p, top) => { for (let i = 0; p && p !== '0' && i < 64; i++, p = parentOf(p)) if (p === String(top)) return true; return false; };
function processIn(dir, except) {
  for (const p of pids()) try { if (!(except && isUnder(p, except)) && within(fs.readlinkSync(`/proc/${p}/cwd`), dir)) return `${fs.readFileSync(`/proc/${p}/comm`, 'utf8').trim().replace(/^\d+\.\d+\.\d+$/, 'claude')} (process ${p})`; } catch { /* Ended, or someone else's. */ }
  return null;
}
// An office started from a tree, by whichever copy of this code. Moving the tree would take the office down.
const officeIn = dir => pids().find(p => { try { const a = fs.readFileSync(`/proc/${p}/cmdline`, 'utf8').split('\0'), i = a.findIndex(x => x.endsWith('/bin/office.js')); return i > 0 && within(a[i], dir) && ['dev', 'serve'].includes(a[i + 1]); } catch { return false; } });
// Someone has this session open, here or in any other terminal.
const isOpen = id => pids().some(p => { try { const a = fs.readFileSync(`/proc/${p}/cmdline`, 'utf8').split('\0'), i = a.indexOf('attach'); return i > 0 && a[i + 1] === id; } catch { return false; } });
// A worker that has finished, and can be moved out of a tree without cutting anything off. Returns why not, or null.
function busy(s) {
  const { name } = ledger.read().get(s.id);
  const done = s.state === 'done' || (s.state === 'working' && claude.activity(s.id).resting && claude.turnEnded(s.id));
  return !done || s.status !== 'idle' ? `${name} is not finished` : claude.tasksOf(s.id) ? `${name} left something running` : isOpen(s.id) ? `${name} is open in a terminal` : null;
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

// Commits that go with a tree: not pushed, and on no other branch here.
const ownCommits = t => ['HEAD', '--not', '--remotes', ...(t.branch ? [`--exclude=${t.branch}`] : []), '--branches'];
const lines = text => text.split('\n').filter(Boolean);

// What the shotgun would throw away, per tree. `stays` says why one would not go even then.
const SHOWN = 200;
export async function lossesIn(dirs, { lookup, leaving }) {
  const out = [], few = all => ({ count: all.length, some: all.slice(0, SHOWN) });
  for (const dir of dirs) {
    const t = await treeAt(dir); if (!t) continue;
    // The branch line comes first, so that trimming does not eat the space a status line can begin with.
    const files = lines(await git(dir, '-c', 'core.quotePath=false', 'status', '--porcelain', '--branch', '--untracked-files=normal', '--ignore-submodules=none')).slice(1);
    const commits = lines(await git(dir, 'log', '--format=%h %s', ...ownCommits(t))), merged = commits.length && !(await notMerged(t, lookup).catch(() => 'unknown'));
    out.push({ dir, branch: t.branch, files: few(files), commits: few(merged ? [] : commits), submodule: await submoduleWork(dir), stays: await whyKept(t, { leaving, discard: true }) });
  }
  return out;
}

// Why a tree has to stay, or null if nothing would be lost. Ignored files do not count: they survive in the trash.
// `leaving` is the worker being fired: its work only has to be pushed, and what it left running does not matter.
// With `discard` its work does not count either. Whoever else uses the tree still does.
export async function whyKept(t, { lookup, leaving = null, discard = false } = {}) {
  t.seated = null;
  try {
    if ((await treesIn(t.repo)).some(o => o.dir !== t.dir && within(o.dir, t.dir))) return 'another tree is inside it';
    if (within(HERE, t.dir)) return 'this office runs from it';
    const office = officeIn(t.dir); if (office) return `an office runs from it (process ${office})`;
    const pid = lockPid(t), sessions = await claude.list(), own = leaving && sessions.find(s => s.id === leaving)?.pid, inside = sessions.filter(s => s.id !== leaving && s.pid && within(s.cwd, t.dir)), staff = ledger.read();
    // One of the office's own workers sitting in it is no obstacle once it is done: `vacate` moves it out.
    const sitter = !leaving && inside.length === 1 && staff.has(inside[0].id) && !staff.get(inside[0].id).firedAt && (!pid || !claude.alive(pid) || pid === inside[0].pid) ? inside[0] : null;
    if (t.lock !== null && !(pid && (sitter || pid === own || !claude.alive(pid)))) return pid ? 'a session is running in it' : `locked${t.lock && `: ${t.lock}`}`;
    if (inside.length && !sitter) return 'another session is using it';
    const taken = sitter && busy(sitter); if (taken) return taken;
    const other = !leaving && processIn(t.dir, sitter?.pid); if (other) return `${other} is running in it`;
    if (discard) return null;
    if (await git(t.dir, 'status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=none')) return 'uncommitted changes';
    if (await submoduleWork(t.dir)) return 'a submodule has commits that are not pushed';
    if (leaving && !(await git(t.dir, 'rev-list', '-1', 'HEAD', '--not', '--remotes'))) return null;
    const why = await notMerged(t, lookup); if (!why && sitter) t.seated = sitter.id; return why && leaving ? `commits that are not pushed, and ${why}` : why;
  } catch (e) { return e.message; }
}

// Removes a tree with a finished worker in it. The worker keeps its desk and its conversation: stopped and started again, it
// sits in the main checkout, where Claude makes it a new tree before it changes anything.
export async function vacate(t, options) {
  const id = t.seated, note = options.note ?? ledger.record; await note('moving', id); // So that nobody joins it meanwhile, see `canJoin`.
  try { await claude.stop(id); return await removeTree(t.dir, options); } catch (e) { return e.message; }
  finally { await claude.wake(id).catch(() => {}); await Promise.resolve(note('moved', id)).catch(() => {}); }
}

// Checks again and moves the tree to the trash. Returns why it stayed, or null once it is gone.
export async function removeTree(dir, options) {
  let t = await treeAt(dir); if (!t) return null;
  // A worker fired right after it was hired can take a moment to end.
  for (let i = 0; options.leaving && i < 100 && lockPid(t) && claude.alive(lockPid(t)); i++) { await new Promise(r => setTimeout(r, 100)); t = (await treeAt(dir)) ?? t; }
  const why = await whyKept(t, options); if (why) return why;
  // A branch whose pull request is still open is only the worker's if Claude or the office made it.
  const unsaved = options.discard ? { commits: lines(await git(dir, 'rev-list', ...ownCommits(t))).length ? ownCommits(t) : null, modules: await submoduleWork(dir) } : {};
  const dropBranch = !!unsaved.commits || !options.leaving || /^worktree-/.test(t.branch) || !(await notMerged(t, options.lookup).catch(() => 'unknown'));
  try { await discard(t, { dropBranch, ...unsaved }); return null; } catch (e) { return e.message; }
}
