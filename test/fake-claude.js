#!/usr/bin/env node
// Stands in for the Claude CLI, with no account and no network. $FAKE is its folder.
//   state.json   fixed answers for the quick tests: agents, nextId, refuse, untrusted
//   agents/      live workers, when state.json says { "live": true }. Prompts steer them: a prompt with "ask" waits
//                for permission, "finish" is done at once, "hand over" is too but still counts as working, anything else keeps working. "unsaved" makes rm refuse, "slowly" makes hiring take a moment.
//   claude/projects  conversations, which outlive their session. A session has one once something was said in it. /clear starts another
//   deaf         in state.json: how many times Escape must be pressed before it interrupts
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
const dir = process.env.FAKE, [cmd, id, ...more] = process.argv.slice(2), args = process.argv.slice(2);
const state = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'))), agents = path.join(dir, 'agents');
fs.appendFileSync(path.join(dir, 'calls'), JSON.stringify({ args, cwd: process.cwd(), session: process.env.CLAUDE_CODE_SESSION_ID ?? null, path: process.env.PATH }) + '\n');
const file = i => path.join(agents, `${i}.json`), load = i => { try { return JSON.parse(fs.readFileSync(file(i))); } catch { return null; } };
// Claude keeps its own line about each session in a second file. It titles a session after its first task, unless --name did.
const save = a => { const job = path.join(dir, 'claude/jobs', a.id); fs.mkdirSync(job, { recursive: true }); fs.writeFileSync(path.join(job, 'state.json'), JSON.stringify({ state: a.state, detail: a.detail, needs: a.needs, tempo: a.status === 'busy' ? 'active' : 'idle', name: a.nameSource && a.name, nameSource: a.nameSource, resumeSessionId: a.sessionId })); keep(a); fs.writeFileSync(`${file(a.id)}.${process.pid}`, JSON.stringify(a)); fs.renameSync(`${file(a.id)}.${process.pid}`, file(a.id)); };
// The second line is for this file: what it needs to go on with a conversation.
const talk = sid => path.join(dir, 'claude/projects/demo', `${sid}.jsonl`);
function keep(a) { if (!a.log?.length) return; fs.mkdirSync(path.dirname(talk(a.sessionId)), { recursive: true }); fs.writeFileSync(talk(a.sessionId), [{ type: 'user', message: { content: a.prompt || a.log[0].replace('You said: ', '') } }, { type: 'fake', agent: a }, ...(a.nameSource ? [{ type: 'ai-title', aiTitle: a.name }] : []), ...(a.log.at(-1) === 'Interrupted' ? [{ type: 'user', message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } }] : a.status === 'idle' ? [{ type: 'system', subtype: 'turn_duration' }, { type: 'system', subtype: 'away_summary', content: 'Said "subtype":"turn_duration"' }] : [])].map(l => `${JSON.stringify(l)}\n`).join('')); }
const steer = (a, text) => Object.assign(a, text && !a.nameSource && { name: `About ${text}`, nameSource: 'auto' }, { waitingFor: undefined, detail: text ? `Doing: ${text}` : '(idle — send a prompt to start)', needs: undefined }, !text ? { state: 'blocked', status: 'idle', needs: 'send a prompt to start' } : /ask/.test(text) ? { state: 'blocked', status: 'waiting', waitingFor: 'permission prompt', needs: `approve ${text}` } : /finish/.test(text) ? { state: 'done', status: 'idle' } : /hand over/.test(text) ? { state: 'working', status: 'idle' } : { state: 'working', status: 'busy' });
const fail = text => { console.error(text); process.exit(1); };

function screen(a, cols, rows, input = '', mode = 'manual mode') {
  const rule = '─'.repeat(cols), body = [`\x1b[1mClaude Code\x1b[0m v0.0.0`, '', `\x1b[36m❯ ${a.prompt}\x1b[0m`, '', ...(a.log ?? []).map(l => `\x1b[32m●\x1b[0m ${l}`)];
  const foot = a.waitingFor ? [rule, 'Do you want to proceed?', '❯ 1. Yes', '  2. No'] : [a.state === 'working' ? '\x1b[33m✻ Working…\x1b[0m' : '✓ Ready', rule, ...`❯ ${input}`.split('\n'), rule, `  ${mode}`];
  return `\x1b[2J\x1b[H${[...body.slice(0, rows - foot.length - 1), ...Array(Math.max(0, rows - foot.length - body.length)).fill(''), ...foot].join('\r\n')}`;
}

if (cmd === 'agents') console.log(JSON.stringify(state.live ? fs.readdirSync(agents).filter(f => f.endsWith('.json')).map(f => load(f.slice(0, -5))).filter(Boolean) : (state.agents ?? [])));
else if (cmd === 'respawn') { const a = load(id); if (!a) fail('No session'); save({ ...a, state: 'blocked', status: 'idle', pid: 999999999 }); }
else if (cmd === '--bg' && id === '--resume') { const a = load(more[0].slice(0, 8)); if (!a) fail('No session'); a.log.push(`You said: ${args.at(-1)}`); save({ ...a, state: 'working', status: 'busy', pid: 999999999 }); console.log(`backgrounded · ${a.id} · ${a.name}`); }
else if (cmd === '--bg' && args.includes('--resume')) {
  // Without a prompt it only waits. A conversation that is open somewhere is copied, and nothing says so but the id.
  const sid = args[args.indexOf('--resume') + 1]; if (!fs.existsSync(talk(sid))) fail(`No conversation found with session ID: ${sid}`); if (state.slowly) await new Promise(r => setTimeout(r, 700));
  const was = JSON.parse(fs.readFileSync(talk(sid), 'utf8').split('\n')[1]).agent, taken = state.copies || fs.readdirSync(agents).some(f => f.endsWith('.json') && load(f.slice(0, -5))?.sessionId === sid), nid = taken ? crypto.randomBytes(4).toString('hex') : sid.slice(0, 8);
  save({ ...was, id: nid, sessionId: taken ? `${nid}-0000-4000-8000-000000000000` : sid, nameSource: undefined, state: 'working', status: 'idle', detail: 'starting…', needs: undefined, waitingFor: undefined, pid: 999999999, cwd: process.cwd() }); console.log(`backgrounded · ${nid}`);
} else if (cmd === '--bg') {
  if (state.untrusted) fail('Workspace not trusted. Run `claude` there once.');
  const nid = state.live ? crypto.randomBytes(4).toString('hex') : state.nextId, named = args.includes('--name'), prompt = args.includes('--') ? args.at(-1) : '', name = named ? args[args.indexOf('--name') + 1] : prompt || args[args.indexOf('--worktree') + 1];
  if (/slowly/.test(prompt)) await new Promise(r => setTimeout(r, 700));
  if (state.live) save(steer({ id: nid, sessionId: `${nid}-0000-4000-8000-000000000000`, name, nameSource: named ? 'user' : undefined, prompt, cwd: process.cwd(), kind: 'background', startedAt: Date.now(), pid: 999999999, log: prompt ? [`Started on: ${prompt}`] : [] }, prompt));
  console.log(`backgrounded · ${nid}`);
} else if (cmd === 'stop') { const a = load(id); if (a && state.kill) try { process.kill(a.pid); } catch { /* It had no real process. */ } if (a) save({ ...a, state: 'stopped', status: undefined, pid: undefined }); if (state.slowStop) await new Promise(r => setTimeout(r, 1500)); }
else if (cmd === 'rm') {
  if (state.refuse && !more.includes('--discard-unpushed')) fail(state.refuse);
  const a = load(id); if (a && /unsaved/.test(a.prompt)) fail(`kept ${id}: its worktree has uncommitted changes`);
  if (a) fs.rmSync(file(id)); else if (state.live) fail(`No session matching '${id}'`);
} else if (cmd === 'logs') { const a = load(id); if (!a) fail('No session'); process.stdout.write(screen(a, 120, 40)); }
else if (cmd === 'attach') {
  let a = load(id), input = '', mode = 0, list = false, last = ''; if (!a) fail(`No session matching '${id}'`);
  if (a.state === 'stopped') fs.appendFileSync(path.join(dir, 'woken'), `${id}\n`); // Real Claude starts a stopped session again.
  const MODES = ['manual mode', 'accept edits on', 'plan mode on'], out = s => process.stdout.write(s), size = () => [process.stdout.columns, process.stdout.rows];
  const paint = force => { const s = list ? `\x1b[2J\x1b[H${state.longList ? '  ✻ someone else\r\n'.repeat(3) : '  Claude Code v0.0.0\r\n  New sessions: Fake · /tmp\r\n\r\n'}  Completed${state.longList ? `\r\n${'─'.repeat(40)}\r\n❯ describe a task for a new session\r\n${'─'.repeat(40)}\r\n  session still running · enter to return · ? for shortcuts` : ''}` : screen(a, ...size(), input, MODES[mode]); if (force || s !== last) out((last = s)); };
  process.stdin.setRawMode(true); process.stdout.on('resize', () => paint(true)); setInterval(() => { a = load(id) ?? process.exit(0); if (a.state === 'stopped') process.exit(0); paint(); }, 100); paint();
  // Keys sent close together can arrive as one piece.
  process.stdin.on('data', d => { for (const k of d.toString().match(/\x1b\[200~[^]*?\x1b\[201~|\x1b\[[\d;]*[A-Za-z]|\x1b\r|[\x00-\x1f\x7f]|[^\x00-\x1f\x7f]+/g) ?? []) press(k); });
  const press = k => {
    if (list) return;
    if (k === '\x1a') process.exit(0);
    else if (k === '\x1b\r') input += '\n';
    else if (k === '\r') { if (a.waitingFor) steer(a, 'finish').log.push('Approved'); else if (input === '/exit') list = true; else if (input === '/clear') Object.assign(a, { sessionId: crypto.randomUUID(), log: [], prompt: '' }); else if (input) { a.log.push(`You said: ${input}`); steer(a, input); } input = ''; save(a); }
    else if (k === '\x1b[Z') mode = (mode + 1) % 3;
    else if (k === '\x1b[D') { if (!input) list = true; }
    else if (k === '\x1b') { a.escapes = (a.escapes ?? 0) + 1; if (['busy', 'waiting'].includes(a.status) && !(a.escapes < JSON.parse(fs.readFileSync(path.join(dir, 'state.json'))).deaf)) { Object.assign(a, { state: 'working', status: 'idle', waitingFor: undefined, needs: undefined }); a.log.push('Interrupted'); } save(a); } // Like the real one, which goes on calling it working.
    else if (k === '\x7f') input = input.slice(0, -1);
    else if (k === '\x15') input = '';
    else if (!k.startsWith('\x1b') || k.startsWith('\x1b[200~')) input += k.replace(/\x1b\[20[01]~/g, '');
    paint();
  };
}
