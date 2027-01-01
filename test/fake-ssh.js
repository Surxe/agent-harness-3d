#!/usr/bin/env node
// Stands in for ssh. The "server" is $FAKE/far: its own home, with its own fake Claude that only a login shell finds.
//   far/down     the server cannot be reached, and open connections break, as ssh does it: exit 255
//   far/silent   it does not answer at all, until this file is gone or the caller gives up
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const far = path.join(process.env.FAKE, 'far'), has = f => fs.existsSync(path.join(far, f)), args = process.argv.slice(2), lost = () => { if (!args.includes('-q')) console.error('ssh: connect to host far port 22: No route to host'); process.exit(255); };
let i = 0; while (args[i]?.startsWith('-')) i += args[i] === '-o' ? 2 : 1;
const [host, script] = args.slice(i); fs.appendFileSync(path.join(far, 'ssh.calls'), `${JSON.stringify({ host, options: args.slice(0, i), script })}\n`);
if (has('down')) { await new Promise(r => setTimeout(r, 100)); lost(); }
while (has('silent')) await new Promise(r => setTimeout(r, 100));
// Nothing of this computer's environment gets there, except what a terminal sends.
const tty = args.includes('-tt'), p = spawn('bash', ['-c', script], { stdio: tty ? 'inherit' : 'pipe', detached: !tty, cwd: path.join(far, 'home'), env: { HOME: path.join(far, 'home'), TERM: process.env.TERM ?? 'dumb', PATH: '/usr/bin:/bin', TMPDIR: path.join(far, 'tmp') } });
if (!tty) { process.stdin.pipe(p.stdin); p.stdin.on('error', () => {}); p.stdout.pipe(process.stdout); p.stderr.pipe(process.stderr); }
p.on('close', c => { process.exitCode = c ?? 1; clearInterval(watch); if (!tty) process.stdin.destroy(); });
// A program in a terminal there is ended when the connection breaks. Any other is not told, and finishes.
const watch = setInterval(() => { if (has('down')) { if (tty) p.kill('SIGHUP'); lost(); } }, 50);
for (const s of ['SIGHUP', 'SIGTERM', 'SIGINT']) process.on(s, () => { if (tty) p.kill(s); process.exit(1); });
