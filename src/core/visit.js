// The side of server.js that runs on the server, from a copy that is removed afterwards. The ledger stays with the office: a sweep
// gets the entries it needs, in a copy that goes too.
import fs from 'node:fs';
import path from 'node:path';
import * as ledger from './ledger.js';
import { git } from './projects.js';
import { bringBack, talks } from './rehire.js';
import { survey, sweep } from './sweep.js';
import { purge, usage } from './trash.js';
import { clear, end, lossesOf, place } from './workers.js';

export async function handle({ act, ...r }, ask) {
  const lookup = async (dir, branch) => ask({ origin: await git(dir, 'config', '--get', 'remote.origin.url').catch(() => 'The repo'), branch });
  if (act === 'hire') return place(r);
  if (act === 'rehire') return bringBack(r, lookup);
  if (act === 'talks') return talks(r.asked);
  if (act === 'losses') return lossesOf(r, lookup);
  if (act === 'sweep') {
    for (const w of r.staff) ledger.record('hired', w.id, { ...w, host: 'local' });
    const trees = await (r.dry ? survey : sweep)({ lookup, projects: r.projects, note: (note, id) => ask({ note, id }) }); if (!r.dry) await purge();
    return { trees, trash: await usage() };
  }
  const done = act === 'end' ? await end(r, lookup) : act === 'clear' ? { kept: await clear(r.id, r.trees.filter(t => fs.existsSync(path.dirname(t))), lookup) } : {};
  await purge(); return done;
}
