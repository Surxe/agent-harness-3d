// Append-only record of who was hired, by whom, and how it ended. Claude does not store the parent itself.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const stateDir = () =>
  process.env.OFFICE_STATE_DIR ?? path.join(process.env.XDG_STATE_HOME ?? path.join(os.homedir(), '.local/state'), 'agent-office');
const file = () => path.join(stateDir(), 'ledger.jsonl');

export function record(type, id, data = {}) {
  fs.mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  fs.appendFileSync(file(), JSON.stringify({ type, id, at: new Date().toISOString(), ...data }) + '\n', { mode: 0o600 });
}

// Creating a folder either succeeds or fails, so two processes can never claim the same name.
const claimed = name => path.join(stateDir(), 'names', name);
export function claim(name) {
  fs.mkdirSync(path.dirname(claimed(name)), { recursive: true, mode: 0o700 });
  try { fs.mkdirSync(claimed(name)); return true; } catch (e) { if (e.code === 'EEXIST') return false; throw e; }
}
export const release = name => fs.rmdirSync(claimed(name));

// Folds the events into one entry per worker, in hiring order.
export function read() {
  const workers = new Map();
  let text = '';
  try { text = fs.readFileSync(file(), 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  for (const line of text.split('\n')) {
    if (!line) continue;
    const { type, id, at, ...data } = JSON.parse(line);
    if (type === 'hired') workers.set(id, { id, hiredAt: at, ...data });
    else if (type === 'fired' && workers.has(id)) Object.assign(workers.get(id), { firedAt: workers.get(id).firedAt ?? at, ...data });
  }
  return workers;
}
