// Removed trees go to one folder outside every repo and are deleted for good after two weeks, so an ignored file that
// mattered, such as a .env, can still be copied back.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { git, projectsDir } from './projects.js';

export const KEEP_DAYS = 14;
export const trashDir = async () => process.env.OFFICE_TRASH_DIR ?? config().trash ?? path.join(await projectsDir(), '.office-trash');

// Moves a tree away, then has git forget it. Moving needs no copying, and nothing is ever forced. Work that only git's data for the tree holds goes
// along when asked: `commits`, what to put in a bundle, and `modules`, the submodules' own data.
export async function discard({ repo, dir, branch, head, lock }, { dropBranch, commits = null, modules = false }) {
  const root = await trashDir(), at = new Date(), entry = path.join(root, `${at.toISOString().replace(/[:.]/g, '-')}-${path.basename(repo)}-${path.basename(dir)}`), to = path.join(entry, 'tree');
  fs.mkdirSync(entry, { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(entry, 'info.json'), JSON.stringify({ at, repo, dir, branch, head }, null, 2), { mode: 0o600 });
  const data = modules && path.join(await git(dir, 'rev-parse', '--absolute-git-dir'), 'modules'), aside = path.join(entry, 'modules');
  try { if (commits) await git(dir, 'bundle', 'create', '--quiet', path.join(entry, 'commits.bundle'), ...commits); fs.renameSync(dir, to); } catch (e) {
    fs.rmSync(entry, { recursive: true }); throw e.code === 'EXDEV' ? new Error(`the trash ${root} is on another disk. Set "trash" in the office's config`) : e;
  }
  try { if (data) fs.renameSync(data, aside); if (lock !== null) await git(repo, 'worktree', 'unlock', dir).catch(() => {}); await git(repo, 'worktree', 'remove', dir); }
  catch (e) { if (data && fs.existsSync(aside)) fs.renameSync(aside, data); fs.renameSync(to, dir); fs.rmSync(entry, { recursive: true }); throw e; }
  if (branch && dropBranch) await git(repo, 'branch', '-D', branch).catch(() => {}); // Another tree can have it checked out.
  return entry;
}

// Only folders this file made: each has a note saying when it came in.
export async function contents() {
  const root = await trashDir(); let names = []; try { names = fs.readdirSync(root); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return names.flatMap(n => { try { const i = JSON.parse(fs.readFileSync(path.join(root, n, 'info.json'), 'utf8')); return Number.isNaN(Date.parse(i.at)) ? [] : [{ ...i, entry: path.join(root, n) }]; } catch { return []; } });
}
export async function purge(now = Date.now()) {
  const old = (await contents()).filter(t => now - Date.parse(t.at) > KEEP_DAYS * 86_400_000);
  for (const t of old) await fs.promises.rm(t.entry, { recursive: true, force: true });
  return old.length;
}
export async function usage() {
  const root = await trashDir(), trees = (await contents()).length;
  const kb = trees ? await new Promise(ok => execFile('du', ['-sk', root], (e, out) => ok(parseInt(out, 10) || 0))) : 0;
  return { root, trees, mb: Math.ceil(kb / 1024) };
}
