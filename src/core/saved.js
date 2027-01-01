// Small files the office keeps between runs, readable only by this user.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { stateDir } from './ledger.js';
import { begun, still } from './process.js';

const file = name => path.join(stateDir(), name);
export function save(name, data) {
  fs.mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  const next = `${file(name)}.${process.pid}`; fs.writeFileSync(next, JSON.stringify(data), { mode: 0o600 }); fs.renameSync(next, file(name));
}
export function load(name) { try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return null; } }
// Reads a file and removes it. Of two offices starting together, only one gets it.
export function take(name) {
  const mine = `${file(name)}.${process.pid}.taken`;
  try { fs.renameSync(file(name), mine); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  try { return JSON.parse(fs.readFileSync(mine, 'utf8')); } catch { return null; } finally { fs.rmSync(mine); }
}

// For one process at a time on this computer, also with two offices open or one in a shell. Gives what lets go of it, or null if someone has it.
// A lock whose process is gone does not count.
export function lock(name) {
  const at = file(`${name}.lock`), mine = `${at}.${process.pid}`; fs.mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  // Linked into place, so nobody ever reads one that is half written.
  fs.writeFileSync(mine, `${process.pid} ${begun(process.pid) ?? ''}`, { mode: 0o600 });
  try {
    for (let i = 0; i < 2; i++) try { fs.linkSync(mine, at); return () => fs.rmSync(at, { force: true }); } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let held = ''; try { held = fs.readFileSync(at, 'utf8'); } catch { continue; /* Let go just now. */ }
      const [pid, began] = held.split(' '); if (still(Number(pid), began)) return null; fs.rmSync(at, { force: true });
    }
    return null;
  } finally { fs.rmSync(mine, { force: true }); }
}
export async function holding(name, busy, run) { const unlock = lock(name); if (!unlock) throw new Error(busy); try { return await run(); } finally { unlock(); } }

// The secret in the office's link. It stays the same, so open pages and bookmarks survive a restart. Delete the
// file and restart to lock out every old link.
export function linkToken() {
  fs.mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  try { fs.writeFileSync(file('token'), crypto.randomBytes(24).toString('base64url'), { mode: 0o600, flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  const token = fs.readFileSync(file('token'), 'utf8').trim();
  if (token.length < 32) throw new Error(`${file('token')} is damaged. Delete it and start again.`);
  return token;
}
