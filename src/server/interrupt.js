// Stops what a worker is doing and leaves it at its desk. Claude has no command for this, so it is done as a person would: Escape in its terminal.
import { canJoin } from '../core/ledger.js';
import { lastLook } from '../core/server.js';
import { list } from '../core/workers.js';
import { joining, openTerminal } from './pty.js';

const ESC = '\x1b', OPEN_MS = 12_000, AGAIN_MS = 3000, GIVE_UP_MS = 9000, rest = ms => new Promise(r => setTimeout(r, ms));
// In a turn: thinking, running something, or asking for permission.
const inTurn = w => ['busy', 'waiting'].includes(w?.running);

export async function interrupt(id, screens) {
  const now = async () => (await list()).find(w => w.id === id), w = await now();
  if (!w || w.desk === null) throw new Error('Nobody works there any more'); if (w.status === 'away') throw new Error(lastLook(w.host)?.why ?? `${w.host} cannot be reached`);
  if (!canJoin(id)) throw new Error('it is being fired or moved');
  if (!inTurn(w)) throw new Error('it is not doing anything');
  const open = screens.joined(id), term = open ?? openTerminal(joining(id), screens.sizeOf(id)); let gone = false;
  try {
    // Once Claude has drawn something it also listens.
    if (!open) await new Promise((ok, bad) => { const late = setTimeout(() => bad(new Error('its terminal did not open')), OPEN_MS); term.onData(() => { clearTimeout(late); ok(); }); term.onExit(() => { gone = true; clearTimeout(late); bad(new Error('its terminal closed')); }); });
    term.write(ESC); const began = Date.now();
    // The first Escape can go to a menu that was open. A second one is only sent while it is still busy: on a resting session it means something else.
    for (let again = false; Date.now() - began < GIVE_UP_MS; await rest(150)) {
      if (!inTurn(await now())) return;
      if (!again && Date.now() - began > AGAIN_MS) { again = true; term.write(ESC); }
    }
    throw new Error('it did not stop. Open its terminal and press Escape');
  } finally { if (!open && !gone) term.kill('SIGHUP'); }
}
