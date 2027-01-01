// What GitHub says about a branch. Asked from this machine, as its gh user.
import { execFile } from 'node:child_process';

export const slug = url => url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/i)?.[1].toLowerCase();
export const pullRequests = (cwd, branch) => new Promise((resolve, reject) =>
  execFile(process.env.OFFICE_GH ?? 'gh', ['pr', 'list', '--head', branch, '--state', 'all', '--json', 'number,state,headRefOid'], { cwd, timeout: 20_000 }, (err, out, stderr) =>
    (err ? reject(new Error(`GitHub could not be asked: ${stderr.trim().split('\n')[0] || err.message}`)) : resolve(JSON.parse(out)))));

// The same for a repo that is not on this computer, by the address of its origin.
export const pullRequestsFor = (origin, branch) => new Promise((resolve, reject) => {
  const repo = slug(origin); if (!repo) return reject(new Error(`${origin} is not on GitHub`));
  execFile(process.env.OFFICE_GH ?? 'gh', ['pr', 'list', '--repo', repo, '--head', branch, '--state', 'all', '--json', 'number,state,headRefOid'], { timeout: 20_000 }, (err, out, stderr) =>
    (err ? reject(new Error(`GitHub could not be asked: ${stderr.trim().split('\n')[0] || err.message}`)) : resolve(JSON.parse(out))));
});

// Addresses of pull requests opened from a branch of this repo since then.
export const openedSince = (cwd, branch, since) => new Promise((resolve, reject) =>
  execFile(process.env.OFFICE_GH ?? 'gh', ['pr', 'list', '--head', branch, '--state', 'all', '--json', 'url,createdAt,isCrossRepository'], { cwd, timeout: 20_000 }, (err, out, stderr) =>
    (err ? reject(new Error(`GitHub could not be asked: ${stderr.trim().split('\n')[0] || err.message}`)) : resolve(JSON.parse(out).filter(p => p.url && !p.isCrossRepository && Date.parse(p.createdAt) >= Date.parse(since)).map(p => p.url)))));

// One pull request by its address, whatever repo it is in.
export const pullRequest = url => new Promise((resolve, reject) =>
  execFile(process.env.OFFICE_GH ?? 'gh', ['pr', 'view', url, '--json', 'state,baseRefName,body'], { timeout: 20_000 }, (err, out, stderr) =>
    (err ? reject(new Error(`GitHub could not be asked: ${stderr.trim().split('\n')[0] || err.message}`)) : resolve(JSON.parse(out)))));

// Why this commit does not count as merged, or null if it is exactly what was merged. A squash merge leaves no other trace.
export async function notMerged({ dir, branch, head }, lookup = pullRequests) {
  if (!branch) return 'not on a branch';
  const all = await lookup(dir, branch), open = all.find(p => p.state === 'OPEN'), merged = all.filter(p => p.state === 'MERGED');
  if (open) return `pull request #${open.number} is open`;
  if (merged.some(p => p.headRefOid === head)) return null;
  if (merged.length) return `its commits are not the ones merged in #${merged[0].number}`;
  return all.length ? `pull request #${all[0].number} was closed without merging` : `no pull request for ${branch}`;
}
