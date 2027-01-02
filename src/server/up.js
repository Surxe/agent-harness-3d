// Starts the office in the background and finds it again, so a desktop icon can do both with one command.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanEnv } from '../core/claude.js';
import { stateDir } from '../core/ledger.js';
import { linkToken, load, save } from '../core/saved.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), START_MS = 30_000, STOP_MS = 40_000;
const runner = port => `office-${port}.json`, logFile = port => path.join(stateDir(), `office-${port}.log`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// The process that keeps an office running signs in here.
export const signIn = port => save(runner(port), { pid: process.pid });
export function runnerPid(port) {
  const pid = load(runner(port))?.pid; if (!pid) return null;
  // After a reboot the same number can belong to something else.
  try { return /office\.js\0(dev|serve)\0/.test(fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8')) ? pid : null; } catch { return null; }
}
async function answers(port) {
  try { return (await fetch(`http://127.0.0.1:${port}/build`, { headers: { cookie: `office_${port}=${linkToken()}` }, signal: AbortSignal.timeout(2000) })).status; } catch { return null; }
}

// A pull can bring new dependencies.
function dependencies(say) {
  const when = f => { try { return fs.statSync(path.join(ROOT, f)).mtimeMs; } catch { return 0; } };
  if (when('node_modules/.package-lock.json') >= when('package-lock.json')) return;
  say('Installing dependencies...'); execFileSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
}

export async function up({ port, say = console.error }) {
  const link = `http://127.0.0.1:${port}/?token=${linkToken()}`, lock = path.join(stateDir(), `starting-${port}`);
  const first = await answers(port); if (first === 200) return link;
  if (first) throw new Error(`Port ${port} is used by something else.`);
  // Two clicks in a row must not start two offices. A lock left by a crash is ignored after a while.
  let mine = false;
  try { if (Date.now() - fs.statSync(lock).mtimeMs > 4 * START_MS) fs.rmdirSync(lock); } catch { /* No lock. */ }
  try { fs.mkdirSync(lock); mine = true; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  try {
    let child = null;
    const begin = () => {
      dependencies(say); say('Starting the office...');
      const log = fs.openSync(logFile(port), 'w', 0o600);
      child = spawn(process.execPath, [path.join(ROOT, 'bin/office.js'), 'dev', '--port', String(port)], { cwd: ROOT, env: cleanEnv(), detached: true, stdio: ['ignore', log, log] }); child.unref(); fs.closeSync(log);
    };
    for (let end = Date.now() + START_MS; Date.now() < end; await sleep(100)) {
      // One that was just closed can still be finishing something. Start the new one when it is gone.
      if (mine && !child && !runnerPid(port)) { begin(); end = Date.now() + START_MS; }
      if ((await answers(port)) === 200) return link;
      if (child && child.exitCode !== null) break;
    }
    const said = (() => { try { return fs.readFileSync(logFile(port), 'utf8').trim().split('\n').slice(-12).join('\n'); } catch { return ''; } })();
    throw new Error(`The office did not start. From ${logFile(port)}:\n${said}`);
  } finally { if (mine) fs.rmSync(lock, { recursive: true, force: true }); }
}

export async function down({ port }) {
  const pid = runnerPid(port); if (!pid) return false;
  process.kill(pid, 'SIGTERM');
  for (const end = Date.now() + STOP_MS; Date.now() < end; await sleep(100)) if (!runnerPid(port)) return true;
  throw new Error(`The office (process ${pid}) is still finishing a hire or a firing.`);
}
