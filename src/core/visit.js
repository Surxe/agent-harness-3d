// The side of server.js that runs on the server, from a copy that is removed afterwards. It has no ledger: that stays with the office.
import fs from 'node:fs';
import path from 'node:path';
import { git } from './projects.js';
import { purge } from './trash.js';
import { clear, end, place } from './workers.js';

export async function handle({ act, ...r }, ask) {
  const lookup = async (dir, branch) => ask({ origin: await git(dir, 'config', '--get', 'remote.origin.url').catch(() => 'The repo'), branch });
  if (act === 'hire') return place({ ...r, guest: true });
  const done = act === 'end' ? await end(r, lookup) : { kept: await clear(r.id, r.trees.filter(t => fs.existsSync(path.dirname(t))), lookup) };
  await purge(); return done;
}
