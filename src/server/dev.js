// Runs the office while its own code is being changed. New code is loaded next to the running office, which only
// steps aside once the new one is ready. Code that does not start never replaces code that works.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './build.js';
import { signIn } from './up.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LOOK_MS = 300, READY_MS = 20_000, OWN = ['src/server/dev.js', 'src/server/build.js'];
const pageOnly = f => /^src\/(web|room)\//.test(f);

// Looking at every file is quick for a repo this small, and git checkouts and editors cannot confuse it.
export function scan(root = ROOT) {
  const found = new Map(), add = f => { try { const s = fs.statSync(path.join(root, f)); found.set(f, `${s.mtimeMs}:${s.size}`); } catch { /* Gone since it was listed. */ } };
  for (const dir of ['bin', 'src']) for (const f of fs.readdirSync(path.join(root, dir), { recursive: true })) if (f.endsWith('.js') || pageOnly(`${dir}/${f}`)) add(path.join(dir, f));
  add('package.json'); add('node_modules/.package-lock.json'); return found;
}
export const changed = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter(f => a.get(f) !== b.get(f));

export async function dev({ port, log = console.log }) {
  let live = null, coming = null, openedAt = 0, stopping = false; const problems = { page: null, server: null };
  const tell = () => { if (live?.connected) live.send({ problem: problems.page ?? problems.server }); };
  const gone = child => (child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise(ok => child.once('exit', ok)));
  // Settles on the message, or fails with whatever the process said before it ended.
  const expect = (child, word) => new Promise((ok, bad) => {
    const late = setTimeout(() => { child.kill('SIGKILL'); end('It took too long to start.'); }, READY_MS);
    const heard = m => { if (m === word) { off(); ok(); } }, exit = () => end(child.said.trim() || 'It ended without saying why.');
    const off = () => { clearTimeout(late); child.off('message', heard); child.off('close', exit); }, end = why => { off(); bad(new Error(why)); };
    child.on('message', heard); child.on('close', exit);
  });

  async function swap() {
    const next = spawn(process.execPath, [path.join(ROOT, 'bin/office.js'), 'serve', '--standby', '--port', String(port)], { stdio: ['ignore', 'inherit', 'pipe', 'ipc'] });
    next.said = ''; next.stderr.on('data', d => { process.stderr.write(d); next.said = (next.said + d).slice(-4000); });
    next.on('error', () => {}); coming = next; next.once('exit', () => { if (coming === next) coming = null; });
    await expect(next, 'ready');
    const old = live; live = null; if (old) { old.kill('SIGTERM'); await gone(old); }
    if (stopping) return next.kill('SIGTERM');
    const open = expect(next, 'open'); next.send({ go: true }); await open;
    live = next; coming = null; openedAt = Date.now(); next.once('exit', () => { if (live === next && !stopping) fell(); });
  }
  // A crash while running. Start it again, unless it only just started: then wait for a change to the code.
  function fell() { live = null; const again = Date.now() - openedAt > 5000; log(`The office stopped by itself.${again ? ' Starting it again.' : ' Waiting for a change to the code.'}`); if (again) wanted.server = true; }

  const wanted = { page: true, server: true }; let before = scan(), settled = before;
  async function apply() {
    if (wanted.page) { wanted.page = false; try { await build(); problems.page = null; } catch (e) { problems.page = e.message; log(`The page was not rebuilt:\n${e.message}`); } }
    if (wanted.server) { wanted.server = false; try { await swap(); problems.server = null; } catch (e) { problems.server = e.message; log(live ? 'The new code did not start, so the old office is still running.' : 'The office did not start. Waiting for a change to the code.'); } }
    tell();
  }
  // One that is still opening is not `live` yet, and would go on alone.
  const stop = async () => { if (stopping) return; stopping = true; await Promise.all([live, coming].filter(Boolean).map(c => { c.kill('SIGTERM'); return gone(c); })); process.exit(0); };
  for (const sign of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sign, stop);

  signIn(port); await apply();
  while (!stopping) {
    await new Promise(r => setTimeout(r, LOOK_MS));
    // Act once two looks in a row agree, so a checkout or a save of many files counts as one change.
    const now = scan(), still = !changed(before, now).length; before = now;
    if (still) {
      const files = changed(settled, now); settled = now;
      if (files.length) { log(`Changed: ${files.slice(0, 5).join(', ')}${files.length > 5 ? ` and ${files.length - 5} more` : ''}`); wanted.page = true; if (files.some(f => !pageOnly(f))) wanted.server = true; }
      if (files.some(f => OWN.includes(f))) log('Restart `npm run dev` to use its own new code.');
    }
    if (still && (wanted.page || wanted.server)) await apply();
  }
}
