// Brings workers back after a reboot, or after Claude's background service died and took them with it.
//
// Claude restarts a single crashed worker by itself within seconds and finishes its task. Stepping in then would
// stop that work, so this only touches workers Claude has given up on ("failed", with no process), and only the
// ones that had a process when the office last looked.
import * as claude from './claude.js';
import { load, save, take } from './saved.js';

const FILE = 'running.json';
const CARRY_ON = 'The computer or Claude\'s background service restarted and cut you off. Check what was already done, then carry on with the task.';

export function remember(workers) {
  const now = Object.fromEntries(workers.filter(w => w.running).map(w => [w.id, w.running]));
  if (JSON.stringify(now) !== JSON.stringify(load(FILE))) save(FILE, now);
}

export async function recover(log = () => {}) {
  const now = await claude.list(), before = take(FILE) ?? {}, back = [];
  // One at a time: the first one also has to start Claude's service.
  for (const s of now) {
    if (!before[s.id] || s.pid || s.state !== 'failed') continue;
    // An idle worker only needs its process. One that was cut off, or was waiting for an answer, needs a nudge.
    const idle = before[s.id] === 'idle';
    try { await (idle ? claude.wake(s.id) : claude.carryOn(s, CARRY_ON)); back.push(s.id); } catch (e) { log(`Could not bring back ${s.name}: ${e.message}`); }
  }
  return back;
}
