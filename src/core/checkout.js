// The main checkout of a repo on GitHub: finding it, and bringing it up to date after a merge without touching anyone's work.
import { execFile } from 'node:child_process';
import { listProjects } from './projects.js';

// A fetch of a large repo takes longer than the questions projects.js asks.
const git = (cwd, ...args) => new Promise((ok, bad) => execFile('git', ['-C', cwd, ...args], { timeout: 5 * 60_000, maxBuffer: 16 << 20, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
  (e, out, err) => (e ? bad(new Error(err.trim().split('\n').at(-1) || e.message)) : ok(out.trimEnd()))));

const slug = url => url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/i)?.[1].toLowerCase();
export async function findCheckout(repo) {
  for (const dir of await listProjects()) if (slug(await git(dir, 'config', '--get', 'remote.origin.url').catch(() => '')) === repo.toLowerCase()) return dir;
  return null;
}
export async function defaultBranch(dir) {
  const name = (await git(dir, 'ls-remote', '--symref', 'origin', 'HEAD')).match(/^ref: refs\/heads\/(\S+)/)?.[1];
  if (!name) throw new Error(`GitHub did not say what the default branch of ${dir} is`); return name;
}

// Says what it did, or why it left the checkout alone. Untracked files do not matter: git itself refuses to overwrite one.
export async function update(dir, branch) {
  const on = await git(dir, 'branch', '--show-current'); if (on !== branch) return `left alone: it is on ${on || 'no branch'}`;
  if (await git(dir, 'status', '--porcelain', '--untracked-files=no', '--ignore-submodules=all')) return 'left alone: it has uncommitted changes';
  await git(dir, 'fetch', '--quiet', '--prune', 'origin');
  if (await git(dir, 'rev-list', '-1', `origin/${branch}..HEAD`)) return `left alone: ${branch} has commits that are not pushed`;
  const was = await git(dir, 'rev-parse', 'HEAD'); await git(dir, 'merge', '--quiet', '--ff-only', `origin/${branch}`);
  // A pull leaves submodules where they were, which then looks like a change of someone's own.
  for (const path of (await git(dir, 'submodule', 'status')).split('\n').filter(l => l[0] === '+').map(l => l.slice(1).split(' ')[1])) {
    const sub = `${dir}/${path}`; if ((await git(sub, 'status', '--porcelain', '--untracked-files=no')) || !(await git(sub, 'branch', '-r', '--contains', 'HEAD'))) continue;
    await git(dir, 'submodule', 'update', '--quiet', '--', path);
  }
  return was === (await git(dir, 'rev-parse', 'HEAD')) ? 'already up to date' : 'updated';
}
