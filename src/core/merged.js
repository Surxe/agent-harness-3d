import { execFile } from 'node:child_process';
import { git } from './projects.js';

const mergedHeads = (cwd, branch) => new Promise(resolve =>
  execFile('gh', ['pr', 'list', '--head', branch, '--state', 'merged', '--json', 'headRefOid'], { cwd, timeout: 20_000 }, (err, out) =>
    resolve(err ? [] : JSON.parse(out).map(p => p.headRefOid))));

// The commit that was merged, or null if anything in the tree is not part of that merge.
export async function mergedCommit(tree, lookup = mergedHeads) {
  if (await git(tree, 'status', '--porcelain')) return null;
  const head = await git(tree, 'rev-parse', 'HEAD');
  return (await lookup(tree, await git(tree, 'rev-parse', '--abbrev-ref', 'HEAD'))).includes(head) ? head : null;
}
