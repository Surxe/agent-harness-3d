// Claude deletes the tree a session is in when it ends. If the worker moved to another tree, the one it was
// hired into is left behind, so the office removes that one itself.
import fs from 'node:fs';
import path from 'node:path';
import * as claude from './claude.js';
import { mergedCommit } from './merged.js';
import { git } from './projects.js';

export const homeTree = w => path.join(w.project, '.claude/worktrees', w.name);

// Claude only starts trees from the default branch. One that is already there under the worker's name is used as it
// is, so a worker can start from work that is not merged yet. Without --no-track, a plain push would go to the base.
export async function addTree(project, name, base) {
  const known = ref => git(project, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`).then(() => true, () => false);
  const from = (await known(`origin/${base}`)) ? `origin/${base}` : (await known(base)) ? base : null;
  if (!from) throw new Error(`There is no branch ${base} in ${project}`);
  await git(project, 'worktree', 'add', '--quiet', '--no-track', '-b', `worktree-${name}`, path.join(project, '.claude/worktrees', name), from); return true;
}
// Undoes addTree after a hire that did not work out. Nobody has been in the tree yet.
export async function dropTree(project, name) {
  await git(project, 'worktree', 'remove', path.join(project, '.claude/worktrees', name)).then(() => git(project, 'branch', '-D', `worktree-${name}`)).catch(() => {});
}

// Returns why the tree was kept, or null once it is gone. Never discards work.
export async function removeHome(w, lookup) {
  const dir = homeTree(w);
  if (!w.tree || !fs.existsSync(dir)) return null;
  const inside = s => s.id !== w.id && s.pid && (s.cwd === dir || s.cwd?.startsWith(dir + path.sep));
  if ((await claude.list()).some(inside)) return `Tree kept: another session is using ${dir}`;
  try {
    if (await git(dir, 'status', '--porcelain')) return `Tree kept: uncommitted changes in ${dir}`;
    if ((await git(dir, 'rev-list', '-1', 'HEAD', '--not', '--remotes')) && !(await mergedCommit(dir, lookup))) return `Tree kept: commits in ${dir} are not pushed`;
    const branch = await git(dir, 'rev-parse', '--abbrev-ref', 'HEAD');
    await git(w.project, 'worktree', 'remove', dir);
    // Only the branch made for this tree. Its commits are pushed or merged, checked above.
    if (branch === `worktree-${w.name}`) await git(w.project, 'branch', '-D', branch);
    return null;
  } catch (e) { return `Tree kept: ${e.message}`; }
}
