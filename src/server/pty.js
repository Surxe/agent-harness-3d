// Opens real terminals: Claude here, or ssh to where it runs.
import pty from 'node-pty';
import { CLAUDE, cleanEnv } from '../core/claude.js';
import { read } from '../core/ledger.js';
import { hostOf, viewer } from '../core/server.js';

// What to run to see a worker. `there` is set for one on a server.
export function joining(id) { const host = hostOf(read().get(id)); return host ? { there: viewer(host, `exec claude attach ${id}`) } : { args: ['attach', id] }; }
export const openTerminal = ({ args, there, cwd = process.cwd() }, { cols, rows }) =>
  pty.spawn(...(there ?? [CLAUDE, args]), { name: 'xterm-256color', cwd, env: { ...cleanEnv(), COLORTERM: 'truecolor' }, cols, rows, encoding: null });
