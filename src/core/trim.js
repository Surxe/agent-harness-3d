// Clears finished trees without anyone running a cleanup command.
import { execFile } from 'node:child_process';
import * as ledger from './ledger.js';
import { git } from './projects.js';
import { list, release } from './workers.js';

const mergedHeads = (cwd, branch) => new Promise(resolve =>
  execFile('gh', ['pr', 'list', '--head', branch, '--state', 'merged', '--json', 'headRefOid'], { cwd, timeout: 20_000 }, (err, out) =>
    resolve(err ? [] : JSON.parse(out).map(p => p.headRefOid))));

// The commit that was merged, or null if anything in the tree is not part of that merge.
export async function mergedCommit(tree, lookup = mergedHeads) {
  if (await git(tree, 'status', '--porcelain')) return null;
  const head = await git(tree, 'rev-parse', 'HEAD');
  return (await lookup(tree, await git(tree, 'rev-parse', '--abbrev-ref', 'HEAD'))).includes(head) ? head : null;
}

export async function trim({ inUse = () => false, lookup } = {}) {
  const gone = [];
  for (const w of await list()) {
    let head = null;
    if (w.status !== 'fired') {
      if (w.status !== 'done' || !w.tree || !w.cwd || w.cwd === w.project || inUse(w.id)) continue;
      if (!(head = await mergedCommit(w.cwd, lookup).catch(() => null))) continue;
    }
    if (await clear(w.id, head)) continue;
    ledger.record('fired', w.id, { kept: null });
    gone.push(w.name);
  }
  return gone;
}

// Returns why the tree was kept, or null once it is gone.
async function clear(id, mergedHead) {
  const kept = await release(id);
  // Claude cannot tell that a squash-merged branch is safe. We can, but only for that exact commit.
  const offer = kept?.match(/--discard-unpushed\s+(([0-9a-f]{7,40})@\S+)/);
  return offer && mergedHead?.startsWith(offer[2]) ? release(id, ['--discard-unpushed', offer[1]]) : kept;
}
