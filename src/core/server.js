// Workers on another computer, reached only over SSH. Nothing is installed there: looking is a short shell command, and hiring
// and firing send this folder's own code along, run it once (visit.js) and remove it. Projects there are written host:/path.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, configFile } from './config.js';
import * as ledger from './ledger.js';
import { load, save } from './saved.js';

const SSH = () => process.env.OFFICE_SSH ?? 'ssh', HERE = path.dirname(fileURLToPath(import.meta.url)), MARK = '@office ', CUT = '@office-next ';
export const quote = s => `'${String(s).replaceAll("'", "'\\''")}'`;
// Claude is only on the PATH of a login shell.
const login = script => `bash -lc ${quote(script)}`;
// Never asks for a password, and notices within about ten seconds that the other side is gone. -q keeps ssh's own messages out of terminals.
const BASE = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', '-o', 'ServerAliveInterval=5', '-o', 'ServerAliveCountMax=2'];
function shared() { fs.mkdirSync(ledger.stateDir(), { recursive: true, mode: 0o700 }); return [...BASE, '-o', 'ControlMaster=auto', '-o', `ControlPath=${path.join(ledger.stateDir(), 'ssh')}`, '-o', 'ControlPersist=60']; }
const alone = [...BASE, '-o', 'ControlPath=none'];

export function server() {
  const s = config().server; if (!s) return null;
  if (!/^[\w.][\w.@-]*$/.test(s.host ?? '')) throw new Error(`"server" in ${configFile()} needs a "host" that ssh knows`);
  const project = s.project ?? '.'; return { ...s, project, projectsDir: s.projectsDir ?? project };
}
export const hostOf = w => (w?.host && w.host !== 'local' ? w.host : null);
// Takes "host:/path" apart. Anything else is a folder on this computer.
export function locate(project) {
  const m = project.match(/^([\w.][\w.@-]*):(.*)$/); if (!m || fs.existsSync(project)) return { host: null, dir: project };
  const s = server(); if (s?.host !== m[1]) throw new Error(`There is no server ${m[1]} in ${configFile()}`);
  return { host: m[1], dir: m[2] || s.project };
}

export class Unreachable extends Error { constructor(host, why) { super(`${host} cannot be reached${why ? `: ${why}` : ''}`); this.unreachable = true; } }
const lastLine = s => s.trim().split('\n').at(-1).trim();
function once(how, host, script, timeout) {
  return new Promise((ok, bad) => { execFile(SSH(), [...how, host, login(script)], { timeout, maxBuffer: 16 << 20 }, (e, out, err) => (!e ? ok(out) : bad(e.code === 255 || e.killed ? new Unreachable(host, lastLine(err)) : new Error(lastLine(err) || lastLine(out) || e.message)))).stdin.end(); });
}
// A shared connection that has just died fails the first command after it, so that one gets a connection of its own.
const sh = (host, script, timeout = 15_000) => once(shared(), host, script, timeout).catch(e => { if (e.unreachable) return once(alone, host, script, timeout); throw e; });
export const logs = (host, id) => sh(host, `claude logs ${quote(id)}`, 10_000);
// What to run in a terminal here to see something there. On a connection of its own: a shared one carries only ten at a time.
export const viewer = (host, script) => [SSH(), ['-q', '-tt', ...alone, host, login(`export COLORTERM=truecolor; ${script}`)]];

// ---- what the server said last, kept in a file so a restart of the office, or the shell, also knows it while the server is away
const FILE = 'server.json', book = () => load(FILE) ?? {};
export const lastLook = host => book()[host] ?? null;
// The lines of a conversation that say how its last turn went, and how much of its end to look at. See turnEnded in claude.js.
export const TURNS = '^[{].*("type":"(user|assistant)"|"subtype":"turn_duration")', TAIL = 1 << 18;
// Claude's own file about a session there. Read like the local ones, see claude.js.
export function stateThere(id) { for (const l of Object.values(book())) if (l.states?.[id]) return l.states[id]; return null; }
const staffOf = host => [...ledger.read().values()].filter(w => hostOf(w) === host && !w.firedAt).map(w => w.id);
// The configured server, and any other that still has workers.
export function hosts() { const all = new Set([...ledger.read().values()].filter(w => hostOf(w) && !w.firedAt).map(hostOf)); let s = null; try { s = server(); } catch { /* Said when it is used. */ } if (s) all.add(s.host); return [...all]; }

// One look at a server: its sessions, Claude's file about each of our workers, and its repos. Never throws: `away` says it failed.
export async function look(host) {
  const began = Date.now(), ids = staffOf(host).filter(id => /^[0-9a-f]{8}$/.test(id)); let now;
  try {
    let s = null; try { s = server(); } catch { /* Said when it is used. */ } const root = s?.host === host ? s.projectsDir : null;
    const out = await sh(host, [`echo; echo ${quote(`${CUT}agents`)}; claude agents --json --all </dev/null || exit 9`,
      ...ids.map(id => `f="\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/jobs/${id}/state.json"; if [ -f "$f" ]; then echo; echo ${quote(CUT + id)}; cat "$f"; c=$(sed -n 's/.*"resumeSessionId": *"\\([0-9a-f-]*\\)".*/\\1/p' "$f" | head -1); t=$(ls -t "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}"/projects/*/"\${c:-none}".jsonl 2>/dev/null | head -1); if [ -n "$t" ]; then echo; echo ${quote(`${CUT}${id}-turn`)}; tail -c ${TAIL} "$t" | grep -aE ${quote(TURNS)} | tail -1 | grep -ao '"subtype":"turn_duration"'; fi; fi`),
      ...(root ? [`echo; echo ${quote(`${CUT}repos`)}; for d in ${quote(root)}/*/; do [ -e "$d/.git" ] && printf '%s\\n' "\${d%/}"; done`] : []), 'exit 0'].join('\n'));
    const parts = new Map(out.split(`\n${CUT}`).slice(1).map(p => { const i = p.indexOf('\n'); return [p.slice(0, i), p.slice(i + 1)]; })), was = lastLook(host)?.states ?? {};
    // A file can be caught while Claude writes it.
    const states = Object.fromEntries(ids.flatMap(id => { try { return [[id, { ...JSON.parse(parts.get(id)), turnEnded: !!parts.get(`${id}-turn`)?.trim() }]]; } catch { return was[id] ? [[id, was[id]]] : []; } }));
    now = { away: false, sessions: JSON.parse(parts.get('agents')).filter(a => ids.includes(a.id)), states, projects: root ? parts.get('repos').split('\n').filter(Boolean) : [] };
  } catch (e) { now = { away: true, why: e.message }; }
  // A look that began earlier can end later, and would not know a worker hired in between.
  const all = book(); if ((all[host]?.began ?? 0) <= began) { all[host] = { ...all[host], ...(now.away ? {} : { why: null }), ...now, began }; save(FILE, all); }
  return lastLook(host);
}
// Where one can hire there: the default folder first, then its repos, as host:/path.
export function projectsThere() { const s = server(); return s ? [...new Set([s.project, ...(lastLook(s.host)?.projects ?? [])])].map(p => `${s.host}:${p}`) : []; }

// ---- running our own code there
const files = () => Object.fromEntries(['core', 'shared'].flatMap(d => fs.readdirSync(path.join(HERE, '..', d)).filter(f => f.endsWith('.js')).map(f => [`${d}/${f}`, fs.readFileSync(path.join(HERE, '..', d, f), 'utf8')])));
const BOOT = `import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import readline from 'node:readline';
const lines = readline.createInterface({ input: process.stdin })[Symbol.asyncIterator](), say = m => new Promise(ok => process.stdout.write('\\n${MARK}' + JSON.stringify(m) + '\\n', ok));
process.stdout.on('error', () => {}); await say({ here: true });
const { files, config, request } = JSON.parse((await lines.next()).value), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'office-visit-'));
const waiting = new Map(), broken = () => new Error('the connection was lost'); let asked = 0, lost = false, out;
const ask = q => new Promise((ok, bad) => { if (lost) return bad(broken()); waiting.set(++asked, { ok, bad }); say({ ask: q, n: asked }); });
(async () => { for (let l; !(l = await lines.next()).done;) { const { n, answer, error } = JSON.parse(l.value), w = waiting.get(n); waiting.delete(n); if (error) w.bad(new Error(error)); else w.ok(answer); } lost = true; for (const w of waiting.values()) w.bad(broken()); })();
try {
  for (const [f, text] of Object.entries({ ...files, 'package.json': '{"type":"module"}', 'config.json': JSON.stringify(config) })) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); }
  Object.assign(process.env, { OFFICE_GUEST: '1', OFFICE_CONFIG: path.join(dir, 'config.json'), OFFICE_STATE_DIR: path.join(dir, 'state') });
  const { handle } = await import(path.join(dir, 'core/visit.js'));
  out = { result: await handle(request, ask) };
} catch (e) { out = { error: { ...e, message: e.message } }; }
fs.rmSync(dir, { recursive: true, force: true }); await say(out); // Whoever hears the answer can count on nothing being left here.
process.exit();`;

// Runs one request there. It can ask things back, several at once, which `answer` gives: GitHub is only asked from this computer.
export function visit(host, request, answer = () => { throw new Error('nobody to ask'); }, timeout = 3 * 60_000) {
  return new Promise((ok, bad) => {
    const { project, projectsDir, trash } = server()?.host === host ? server() : {};
    const p = spawn(SSH(), [...alone, host, login(`exec node --input-type=module -e ${quote(BOOT)}`)], { stdio: 'pipe' }); let buf = '', err = '', here = false, done = false;
    const timer = setTimeout(() => p.kill(), timeout), end = (f, v) => { if (done) return; done = true; clearTimeout(timer); f(v); };
    const heard = m => {
      if (m.here) { here = true; p.stdin.write(`${JSON.stringify({ files: files(), config: { project, projectsDir, trash }, request })}\n`); }
      if (m.ask) Promise.resolve().then(() => answer(m.ask)).then(a => ({ n: m.n, answer: a }), e => ({ n: m.n, error: e.message })).then(a => p.stdin.write(`${JSON.stringify(a)}\n`));
      if (m.error) end(bad, Object.assign(new Error(m.error.message), m.error)); if ('result' in m) end(ok, m.result);
    };
    p.stdin.on('error', () => {}); p.stderr.on('data', d => { err = (err + d).slice(-4000); }); p.on('error', e => end(bad, e));
    p.stdout.setEncoding('utf8').on('data', d => { const ls = (buf + d).split('\n'); buf = ls.pop(); for (const l of ls) if (l.startsWith(MARK)) heard(JSON.parse(l.slice(MARK.length))); });
    p.on('close', code => end(bad, here ? Object.assign(new Error(`The connection to ${host} was lost halfway`), { lost: true }) : code === 255 ? new Unreachable(host, lastLine(err)) : new Error(`${host}: ${lastLine(err) || `ended with ${code}`}`)));
  });
}
