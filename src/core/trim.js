// `at` picks one computer: null is this one. Otherwise all.
// Retries the trees and sessions that were kept when their worker was fired. A worker only ever leaves when someone fires it.
import * as ledger from './ledger.js';
import { lock } from './saved.js';
import { hostOf } from './server.js';
import { list, release } from './workers.js';

export async function trim({ lookup, at } = {}) {
  const gone = [];
  for (const w of await list({ fresh: false })) {
    if (w.status !== 'fired' || (at !== undefined && hostOf(w) !== at)) continue;
    // Someone can be bringing it back.
    const unlock = lock(`worker-${w.id}`); if (!unlock) continue;
    try { if (!ledger.read().get(w.id)?.kept || (await release(w.id, lookup))) continue; ledger.record('fired', w.id, { kept: null }); gone.push(w.name); } finally { unlock(); }
  }
  return gone;
}
