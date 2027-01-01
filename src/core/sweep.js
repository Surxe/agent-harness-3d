// Clears away stray trees in every repo. Workers make trees however they like and are told nothing about this.
import path from 'node:path';
import { config } from './config.js';
import * as ledger from './ledger.js';
import { listProjects } from './projects.js';
import { pullRequestsFor } from './merged.js';
import { hostOf, visit } from './server.js';
import { homeTree, removeTree, treesIn, vacate, whyKept } from './trees.js';

// Off until the config says otherwise. `office trim` works either way.
export const sweeps = () => config().sweep === true;

// Every tree, with why it stays or null if it can go. Changes nothing.
export async function survey({ lookup, projects } = {}) {
  const fired = [...ledger.read().values()].filter(w => w.firedAt && w.kept && !hostOf(w)), found = [];
  for (const repo of projects ?? (await listProjects())) for (const t of await treesIn(repo).catch(() => [])) {
    const leaving = fired.find(w => homeTree(w) === t.dir || w.trees?.includes(t.dir))?.id ?? null;
    found.push({ ...t, name: `${path.basename(repo)}/${path.basename(t.dir)}`, leaving });
  }
  // A few at a time: each asks GitHub.
  const todo = [...found]; await Promise.all(Array.from({ length: 4 }, async () => { for (let t; (t = todo.shift());) t.why = await whyKept(t, { lookup, leaving: t.leaving }); }));
  return found;
}

// Trees of fired workers are left to trim, which also ends their sessions for good.
export async function sweep(options = {}) {
  const all = await survey(options);
  for (const t of all) if (!t.why && !t.leaving) { t.why = await (t.seated ? vacate : (at, o) => removeTree(at.dir, o))(t, { lookup: options.lookup, note: options.note }); t.gone = !t.why; }
  return all;
}

// The same on a server, which also empties old trees out of the trash there. There is no ledger there, so what it says about our
// workers goes along, and a worker that is being moved is written down here. Returns the trees and what is in the trash.
export async function sweepThere(host, { dry = false, projects, lookup = pullRequestsFor } = {}) {
  const staff = [...ledger.read().values()].filter(w => hostOf(w) === host && (!w.firedAt || w.kept)), known = new Set(staff.map(w => w.id));
  const answer = q => (!q.note ? lookup(q.origin, q.branch) : /^mov(ing|ed)$/.test(q.note) && known.has(q.id) ? (ledger.record(q.note, q.id), true) : Promise.reject(new Error('unknown note')));
  const { trees, trash } = await visit(host, { act: 'sweep', dry, projects, staff }, answer, 10 * 60_000); return { trash, trees: trees.map(t => ({ ...t, name: `${host}:${t.name}` })) };
}
export const purgeThere = host => visit(host, { act: 'purge' });
