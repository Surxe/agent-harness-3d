// Runs the Claude CLI on this computer. For one on a server see server.js.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { alive, still } from './process.js';
import * as server from './server.js';

export const CLAUDE = process.env.OFFICE_CLAUDE ?? 'claude';

// A worker must not inherit the identity of the session that happened to start it.
const PER_SESSION = ['CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_JOB_DIR'];
export function cleanEnv(env = process.env) {
  const out = { ...env };
  for (const key of PER_SESSION) delete out[key];
  // On a server our code is there for a moment only. If this is what starts Claude's service, it must not keep paths that are about to be removed.
  if (env.OFFICE_GUEST) for (const key of Object.keys(out)) if (key.startsWith('OFFICE_')) delete out[key];
  return out;
}

// What every worker gets, whatever project it is in: the `office` command and /office:hire. Not on a server (a `guest`), where the
// plugin and the ledger are not, so workers there cannot hire.
export const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../plugin');
const guest = () => !!process.env.OFFICE_GUEST;
function workerEnv() { const env = cleanEnv(); return guest() ? env : { ...env, PATH: `${path.join(PLUGIN, 'bin')}:${env.PATH}` }; }

export class ClaudeError extends Error {}

export function run(args, { cwd, timeout = 60_000, env = cleanEnv() } = {}) {
  return new Promise((resolve, reject) => {
    execFile(CLAUDE, args, { cwd, env, timeout, maxBuffer: 16 << 20 }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout);
      const text = `${stdout}\n${stderr}`.trim() || err.message;
      const error = new ClaudeError(text);
      error.untrusted = /workspace not trusted/i.test(text);
      reject(error);
    });
  });
}

// Claude's own title for a session, its line about what the session is doing, and what it wants from you. `claude agents`
// does not pass these on, or in the title's case does not say that it is only a stand-in, so they come from its state file. That file is not a promised format: without it the office only says less.
const home = (...p) => path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude'), ...p);
function stateOf(id) {
  try { return JSON.parse(fs.readFileSync(home('jobs', id, 'state.json'), 'utf8')); } catch (e) { const s = server.stateThere(id); if (s) return s; throw e; }
}
export function activity(id) {
  try {
    const s = stateOf(id);
    const text = v => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, 300) : null);
    // Until Claude or the user has named a session, its name is a piece of the prompt or its tree, with no source.
    const title = s.nameSource ? text(s.name) : null;
    // Interrupted, a session still counts as working, and now and then one that simply finished does too. Both rest with nothing running.
    const resting = s.tempo === 'idle' && !s.inFlight?.tasks;
    // Before its first task a session says "starting…", then "(idle — send a prompt to start)". Left alone for 45
    // seconds it says it is stuck on a startup dialog, even when its prompt is simply empty.
    return /^(\(idle\b|starting…$|stuck on a startup dialog$)/.test(s.detail ?? '') ? { title, doing: null, asking: null, fresh: true, resting } : { title, doing: text(s.detail), asking: text(s.needs), fresh: false, resting };
  } catch { return { title: null, doing: null, asking: null, fresh: false, resting: false }; }
}

// The tree a session works in now. Once it has stopped, `claude agents` only knows the folder it was started from.
export function treeOf(id, session) { let s = null; try { s = stateOf(id); } catch { /* Use what `claude agents` says. */ } return (typeof s?.worktreePath === 'string' ? s.worktreePath : session?.cwd) ?? null; }

// The conversation a session is in. /clear and /resume in its terminal change that, while the session keeps its id. Once it has stopped,
// `claude agents` names the first one again, so Claude's file about it goes first.
export function conversationOf(id, session) { let s = null; try { s = stateOf(id); } catch { /* Use what `claude agents` says. */ } return s?.resumeSessionId ?? session?.sessionId ?? null; }
const files = (...p) => { try { return fs.readdirSync(home(...p)); } catch { return []; } };
// Where each conversation is kept. Claude has one only once something was said, and removes it after a while (30 days by default).
export function transcripts() {
  const found = new Map(), age = f => fs.statSync(f).mtimeMs;
  for (const d of files('projects')) for (const f of files('projects', d)) if (/^[0-9a-f-]{36}\.jsonl$/.test(f)) { const at = home('projects', d, f), id = f.slice(0, -6); if (!found.has(id) || age(at) > age(found.get(id))) found.set(id, at); }
  return found;
}
// Whether the last turn of a session ran to its end. Claude leaves one that says someone else is still working on "working", which is also
// how an interrupted one looks. Only the conversation tells them apart: a finished turn closes with a line of its own.
export function turnEnded(id) {
  try {
    const s = stateOf(id); if ('turnEnded' in s) return s.turnEnded; // Looked up on its server, see server.js.
    const name = `${s.resumeSessionId ?? s.sessionId}.jsonl`, file = files('projects').map(d => home('projects', d, name)).map(f => ({ f, at: fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs })).filter(x => x.at).sort((a, b) => b.at - a.at)[0]?.f; if (!file) return false;
    const size = fs.statSync(file).size, b = Buffer.alloc(Math.min(server.TAIL, size)), fd = fs.openSync(file); try { fs.readSync(fd, b, 0, b.length, size - b.length); } finally { fs.closeSync(fd); }
    // Quotes inside a message are escaped, so this cannot match what someone wrote.
    return !!b.toString().split('\n').findLast(l => new RegExp(server.TURNS).test(l))?.includes('"subtype":"turn_duration"');
  } catch { return false; }
}
// Its last title and the first thing that was asked in it. Only the ends are read, because these files can be very long.
export function about(file) {
  const END = 1 << 20, size = fs.statSync(file).size, fd = fs.openSync(file), read = from => { const b = Buffer.alloc(Math.min(END, size)); return b.toString('utf8', 0, fs.readSync(fd, b, 0, b.length, from)); };
  try {
    const rows = text => text.split('\n').flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; /* Cut off. */ } }), words = m => (typeof m === 'string' ? m : m?.find?.(c => c.type === 'text')?.text)?.trim();
    const named = rows(read(Math.max(0, size - END))).findLast(r => r.customTitle ?? r.aiTitle), asked = rows(read(0)).filter(r => r.type === 'user' && !r.isMeta).map(r => words(r.message?.content)).find(t => t && !t.startsWith('<'));
    return { title: named ? (named.customTitle ?? named.aiTitle) : null, about: asked?.replace(/\s+/g, ' ').slice(0, 300) ?? null };
  } finally { fs.closeSync(fd); }
}
// The process that has a conversation open, in any terminal or left behind by a session that is gone, or null. `own` does not count.
export function openIn(conversation, own) {
  for (const f of files('sessions')) try { const s = JSON.parse(fs.readFileSync(home('sessions', f), 'utf8')); if (s.sessionId === conversation && s.pid !== own && still(s.pid, s.procStart)) return s.pid; } catch { /* Just ended, or not about a session. */ }
  return null;
}

// The pull requests a session opened itself. Claude does not list ones it only looked at.
export function pullRequestsOf(id) { try { return (stateOf(id).children ?? []).filter(c => c.kind === 'pr' && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(c.href)).map(c => c.href); } catch { return []; } }
// Commands it left running, such as a dev server.
export function tasksOf(id) { try { return stateOf(id).inFlight?.tasks ?? 0; } catch { return 0; } }

export const list = async () => JSON.parse(await run(['agents', '--json', '--all']));
// `claude stop` returns before the process is gone, and a live process still locks its tree.
export async function stop(id) {
  const pid = (await list()).find(s => s.id === id)?.pid, ended = async ms => { for (const end = Date.now() + ms; alive(pid); await new Promise(r => setTimeout(r, 100))) if (Date.now() > end) return false; return true; };
  await run(['stop', id]).catch(e => { if (pid) throw e; }); // Already stopped is fine.
  if (!pid || (await ended(10_000))) return;
  try { process.kill(pid, 'SIGTERM'); } catch { /* Just ended. */ }
  if (!(await ended(5000))) throw new ClaudeError(`Its process ${pid} does not end`);
}
export { alive };
export const logs = (id, host) => (host ? server.logs(host, id) : run(['logs', id]));
// Starts a dead session's process again. It waits for input; an unfinished task is not picked up.
export const wake = id => run(['respawn', id], { env: workerEnv() });
// Continues a dead session under the same id, with the options it was hired with.
export const carryOn = ({ sessionId, cwd }, prompt) => run(['--bg', '--resume', sessionId, '--', prompt], { cwd, env: workerEnv() });
export const remove = id => run(['rm', id]);

// Never pass --name: it replaces the title Claude would write, for good and everywhere. `tree` is the name of its tree.
// `resume` continues a conversation, which brings its model and permission mode along. Claude goes back to the tree it was last in if that is there.
export async function startBackground({ cwd, tree, model, permissionMode, prompt, resume }) {
  const args = ['--bg', ...(guest() ? [] : ['--plugin-dir', PLUGIN])];
  // Claude's service hands PATH on to a worker but not other variables. Without this one, a worker of an office that
  // keeps its own state would hire into the default office.
  if (process.env.OFFICE_STATE_DIR && !guest()) args.push('--settings', JSON.stringify({ env: { OFFICE_STATE_DIR: process.env.OFFICE_STATE_DIR } }));
  if (tree) args.push('--worktree', tree);
  if (model) args.push('--model', model);
  if (permissionMode) args.push('--permission-mode', permissionMode);
  if (resume) args.push('--resume', resume);
  if (prompt) args.push('--', prompt);
  const out = await run(args, { cwd, env: workerEnv() });
  const id = out.match(/backgrounded\s*·\s*([0-9a-f]{8})/)?.[1];
  if (!id) throw new ClaudeError(`Claude started, but its id was not in the output:\n${out}`);
  return id;
}
